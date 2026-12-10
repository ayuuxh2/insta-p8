-- Apply after schema.sql on new projects. Apply once to existing projects before the P0 build.
BEGIN;

ALTER TABLE public.users
  ALTER COLUMN access_token DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS connection_id UUID,
  ADD COLUMN IF NOT EXISTS profile_picture_url TEXT,
  ADD COLUMN IF NOT EXISTS sending_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS send_window_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS send_window_count INTEGER NOT NULL DEFAULT 0;

-- Remove legacy plaintext credentials. The direct Instagram login replaces them.
UPDATE public.users SET access_token = NULL, token_expires_at = NULL
  WHERE access_token IS NOT NULL AND connection_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_connected_instagram_business_account
  ON public.users (business_account_id) WHERE connection_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.webhook_events'::regclass AND conname = 'webhook_events_user_fk'
  ) THEN
    ALTER TABLE public.webhook_events ADD CONSTRAINT webhook_events_user_fk
      FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

ALTER TABLE public.unlock_attempts
  ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES public.users (id) ON DELETE CASCADE;
DELETE FROM public.unlock_attempts AS attempt WHERE user_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.automations AS rule WHERE rule.id::TEXT = split_part(attempt.key, '::', 2));

-- The old queue has no worker in this repository. Invalidate any residual credentials.
ALTER TABLE public.dm_queue ALTER COLUMN access_token DROP NOT NULL;
UPDATE public.dm_queue SET access_token = NULL, status = 'cancelled' WHERE access_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.instagram_deletion_receipts (
  request_hash TEXT PRIMARY KEY,
  confirmation_code UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Browser sessions belong to the app, so no browser role needs these tables.
DO $$
DECLARE
  relation_name TEXT;
  column_names TEXT;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'users','conversations','messages','webhook_events','automations','media_cache',
    'ice_breakers','content_pool','scheduler_config','reels_posts','dm_queue',
    'unlock_attempts','instagram_deletion_receipts'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', relation_name);
    SELECT string_agg(quote_ident(column_name), ', ') INTO column_names FROM information_schema.columns
      WHERE table_schema = 'public' AND columns.table_name = relation_name;
    EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated', column_names, relation_name);
    EXECUTE format('DROP POLICY IF EXISTS block_browser_access ON public.%I', relation_name);
    EXECUTE format('CREATE POLICY block_browser_access ON public.%I AS RESTRICTIVE TO anon, authenticated USING (false) WITH CHECK (false)', relation_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', relation_name);
  END LOOP;
END $$;

-- Cover historical bootstrap scripts that granted anonymous bucket writes.
DROP POLICY IF EXISTS "Media Public Uploads" ON storage.objects;
DROP POLICY IF EXISTS "Media Public Viewing" ON storage.objects;
DROP POLICY IF EXISTS "Media Public Update" ON storage.objects;
DROP POLICY IF EXISTS "Media Public Deletion" ON storage.objects;
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Public Uploads" ON storage.objects;
DROP POLICY IF EXISTS "Public Viewing" ON storage.objects;
DROP POLICY IF EXISTS "Public Deletion" ON storage.objects;
DROP POLICY IF EXISTS block_legacy_bucket_browser_access ON storage.objects;
CREATE POLICY block_legacy_bucket_browser_access ON storage.objects AS RESTRICTIVE TO anon, authenticated
  USING (bucket_id NOT IN ('media', 'reels')) WITH CHECK (bucket_id NOT IN ('media', 'reels'));
UPDATE storage.buckets SET public = false WHERE id IN ('media', 'reels');

CREATE OR REPLACE FUNCTION public.reserve_instagram_send(
  p_owner_id BIGINT, p_connection_id UUID, p_rule_id UUID DEFAULT NULL
)
RETURNS TABLE (status TEXT, credential TEXT)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  account public.users%ROWTYPE;
  checked_at TIMESTAMPTZ;
BEGIN
  SELECT * INTO account FROM public.users WHERE id = p_owner_id FOR UPDATE;
  checked_at := clock_timestamp();
  IF account.connection_id IS NULL OR account.connection_id IS DISTINCT FROM p_connection_id OR account.access_token IS NULL
    OR account.token_expires_at IS NULL OR account.token_expires_at <= checked_at THEN
    RETURN QUERY SELECT 'reconnect'::TEXT, NULL::TEXT;
  ELSIF account.sending_paused THEN
    RETURN QUERY SELECT 'paused'::TEXT, NULL::TEXT;
  ELSIF p_rule_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.automations WHERE id = p_rule_id AND user_id = p_owner_id AND is_active
  ) THEN
    RETURN QUERY SELECT 'inactive'::TEXT, NULL::TEXT;
  ELSE
    IF account.send_window_started_at IS NULL OR account.send_window_started_at <= checked_at - interval '1 minute' THEN
      UPDATE public.users SET send_window_started_at = checked_at, send_window_count = 1 WHERE id = p_owner_id;
    ELSIF account.send_window_count < 30 THEN
      UPDATE public.users SET send_window_count = send_window_count + 1 WHERE id = p_owner_id;
    ELSE
      RETURN QUERY SELECT 'limited'::TEXT, NULL::TEXT;
      RETURN;
    END IF;
    RETURN QUERY SELECT 'allowed'::TEXT, account.access_token;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.delete_instagram_account(p_owner_id BIGINT, p_request_hash TEXT)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  code UUID;
BEGIN
  INSERT INTO public.instagram_deletion_receipts (request_hash) VALUES (p_request_hash)
  ON CONFLICT (request_hash) DO NOTHING RETURNING confirmation_code INTO code;
  IF code IS NULL THEN
    SELECT confirmation_code INTO code FROM public.instagram_deletion_receipts WHERE request_hash = p_request_hash;
    RETURN code;
  END IF;

  PERFORM id FROM public.users WHERE id = p_owner_id FOR UPDATE;
  DELETE FROM public.unlock_attempts AS attempt USING public.automations AS rule
    WHERE rule.user_id = p_owner_id AND split_part(attempt.key, '::', 2) = rule.id::TEXT;
  DELETE FROM public.webhook_events WHERE user_id = p_owner_id;
  DELETE FROM public.dm_queue WHERE user_id = p_owner_id::TEXT;
  -- The other account tables reference users ON DELETE CASCADE.
  DELETE FROM public.users WHERE id = p_owner_id;
  RETURN code;
END
$$;

CREATE OR REPLACE FUNCTION public.replace_instagram_ice_breakers(p_owner_id BIGINT, p_connection_id UUID, p_items JSONB)
RETURNS SETOF public.ice_breakers
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM id FROM public.users WHERE id = p_owner_id AND connection_id = p_connection_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Instagram connection changed';
  END IF;
  DELETE FROM public.ice_breakers WHERE user_id = p_owner_id;
  RETURN QUERY
    INSERT INTO public.ice_breakers (user_id, question, response, is_active)
    SELECT p_owner_id, item.question, item.response, true
    FROM jsonb_to_recordset(p_items) AS item(question TEXT, response TEXT)
    RETURNING *;
END
$$;

CREATE OR REPLACE FUNCTION public.bump_unlock_attempt(p_key TEXT, p_owner_id BIGINT, p_connection_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  attempts INTEGER;
BEGIN
  PERFORM id FROM public.users WHERE id = p_owner_id AND connection_id = p_connection_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.unlock_attempts (key, count, updated_at, user_id) VALUES (p_key, 1, now(), p_owner_id)
  ON CONFLICT (key) DO UPDATE SET count = public.unlock_attempts.count + 1, updated_at = now(), user_id = p_owner_id
  WHERE public.unlock_attempts.user_id IS NULL OR public.unlock_attempts.user_id = p_owner_id
  RETURNING count INTO attempts;
  RETURN attempts;
END
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_instagram_send(BIGINT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_instagram_account(BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.replace_instagram_ice_breakers(BIGINT, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bump_unlock_attempt(TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.bump_unlock_attempt(TEXT, BIGINT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_instagram_send(BIGINT, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_instagram_account(BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.replace_instagram_ice_breakers(BIGINT, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.bump_unlock_attempt(TEXT, BIGINT, UUID) TO service_role;

-- Some older deployments installed this optional auto-migration RPC.
DO $$
BEGIN
  IF to_regprocedure('public.exec_sql(text)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.exec_sql(TEXT) FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
