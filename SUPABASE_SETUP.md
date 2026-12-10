# Supabase setup

For a fresh project, open the Supabase SQL editor and apply [schema.sql](schema.sql) followed by [09-p0-security.sql](scripts/09-p0-security.sql). For an existing installation, follow the migration and rollback steps in [P0_RELEASE.md](P0_RELEASE.md).

Set `NEXT_PUBLIC_SUPABASE_URL` and the server-only `SUPABASE_SERVICE_ROLE_KEY` in the deployment environment. The browser uses the app's Instagram session cookie. Supabase browser roles have no access to application data. [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)

Run [check-p0-database.sql](scripts/check-p0-database.sql) in a disposable project. Its transaction rolls back all synthetic fixtures.

## Unlock attempt cleanup

To remove records older than 24 hours, enable `pg_cron` in the Supabase dashboard and schedule this job once.

```sql
SELECT cron.schedule('purge-unlock-attempts', '0 * * * *',
  $$DELETE FROM public.unlock_attempts WHERE updated_at < NOW() - INTERVAL '24 hours'$$);
```
