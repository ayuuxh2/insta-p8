-- Run in a disposable project after schema.sql and 09-p0-security.sql.
-- All fixtures and changes roll back, including send reservations.
BEGIN;

DO $$
DECLARE
  table_name TEXT;
  browser_role TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users','conversations','messages','webhook_events','automations','media_cache','ice_breakers',
    'content_pool','scheduler_config','reels_posts','dm_queue','unlock_attempts','instagram_deletion_receipts'
  ] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || table_name)::REGCLASS) THEN
      RAISE EXCEPTION 'RLS disabled for %', table_name;
    END IF;
    FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF has_table_privilege(browser_role, 'public.' || table_name, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES')
        OR has_any_column_privilege(browser_role, 'public.' || table_name, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
        RAISE EXCEPTION '% still has browser grants on %', browser_role, table_name;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH browser_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(browser_role, 'public.reserve_instagram_send(bigint,uuid,uuid)', 'EXECUTE')
      OR has_function_privilege(browser_role, 'public.delete_instagram_account(bigint,text)', 'EXECUTE')
      OR has_function_privilege(browser_role, 'public.replace_instagram_ice_breakers(bigint,uuid,jsonb)', 'EXECUTE')
      OR has_function_privilege(browser_role, 'public.bump_unlock_attempt(text,bigint,uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION '% still has access to a P0 function', browser_role;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id IN ('media', 'reels') AND public) THEN
    RAISE EXCEPTION 'Legacy bucket is public';
  END IF;
END $$;

SET LOCAL ROLE service_role;

INSERT INTO public.users (id, username, access_token, business_account_id, connection_id, token_expires_at)
VALUES
  (91001, 'p0_synthetic_account_1', 'encrypted-fixture-a', 91011, '11111111-1111-1111-1111-111111111111', now() + interval '1 hour'),
  (91002, 'p0_synthetic_account_2', 'encrypted-fixture-b', 91012, '22222222-2222-2222-2222-222222222222', now() + interval '1 hour');

INSERT INTO public.automations (id, user_id, name, trigger_type, trigger_value, response_content, is_active)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 91001, 'Synthetic', 'keyword', 'test', '{}', true);

DO $$
DECLARE
  a CONSTANT UUID := '11111111-1111-1111-1111-111111111111';
  b CONSTANT UUID := '22222222-2222-2222-2222-222222222222';
  rule CONSTANT UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  code UUID;
BEGIN
  IF (SELECT status FROM public.reserve_instagram_send(91001, b)) IS DISTINCT FROM 'reconnect' THEN
    RAISE EXCEPTION 'Account A accepted account B connection';
  END IF;
  IF (SELECT status FROM public.reserve_instagram_send(91002, b, rule)) IS DISTINCT FROM 'inactive' THEN
    RAISE EXCEPTION 'Account B accepted account A rule';
  END IF;
  FOR n IN 1..30 LOOP
    IF (SELECT credential FROM public.reserve_instagram_send(91001, a, rule)) IS DISTINCT FROM 'encrypted-fixture-a' THEN
      RAISE EXCEPTION 'Account A reservation % failed', n;
    END IF;
  END LOOP;
  IF (SELECT status FROM public.reserve_instagram_send(91001, a, rule)) IS DISTINCT FROM 'limited' THEN
    RAISE EXCEPTION 'Account A exceeded its cap';
  END IF;
  IF (SELECT status FROM public.reserve_instagram_send(91002, b)) IS DISTINCT FROM 'allowed' THEN
    RAISE EXCEPTION 'Account A limit affected account B';
  END IF;
  UPDATE public.users SET sending_paused = true WHERE id = 91001;
  IF (SELECT status FROM public.reserve_instagram_send(91001, a, rule)) IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'Paused account was authorized';
  END IF;
  UPDATE public.users SET token_expires_at = now() - interval '1 minute' WHERE id = 91002;
  IF (SELECT status FROM public.reserve_instagram_send(91002, b)) IS DISTINCT FROM 'reconnect' THEN
    RAISE EXCEPTION 'Expired account was authorized';
  END IF;
  UPDATE public.users SET access_token = NULL, connection_id = NULL WHERE id = 91001;
  IF (SELECT status FROM public.reserve_instagram_send(91001, a, rule)) IS DISTINCT FROM 'reconnect' THEN
    RAISE EXCEPTION 'Disconnected account was authorized';
  END IF;

  INSERT INTO public.webhook_events (user_id, event_type) VALUES (91001, 'fixture'), (91002, 'fixture');
  INSERT INTO public.conversations (user_id, recipient_id, recipient_username) VALUES (91002, '987', 'fixture');
  PERFORM public.bump_unlock_attempt('987::fixture', 91002, b);
  code := public.delete_instagram_account(91002, repeat('b', 64));
  IF code IS NULL OR code IS DISTINCT FROM public.delete_instagram_account(91002, repeat('b', 64)) THEN
    RAISE EXCEPTION 'Deletion was not idempotent';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE id = 91002)
    OR EXISTS (SELECT 1 FROM public.conversations WHERE user_id = 91002)
    OR EXISTS (SELECT 1 FROM public.webhook_events WHERE user_id = 91002)
    OR EXISTS (SELECT 1 FROM public.unlock_attempts WHERE user_id = 91002)
    OR NOT EXISTS (SELECT 1 FROM public.webhook_events WHERE user_id = 91001) THEN
    RAISE EXCEPTION 'Deletion did not isolate and remove the requested account';
  END IF;
END $$;

ROLLBACK;
