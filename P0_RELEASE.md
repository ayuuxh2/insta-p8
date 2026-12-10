# Insta-P8 P0 release gate

## Audit of main

| Path | Baseline before P0 |
| --- | --- |
| [Instagram login and callback](app/api/instagram/callback/route.ts) | Direct Instagram Login existed. The callback relayed the authorization code through the browser and exchanged it without OAuth state. The account token was stored as plaintext. |
| [Sessions](lib/instagram-session.ts) and [logout](app/api/instagram/logout/route.ts) | Signed cookies existed. Client-side state came from local storage. Signing out only cleared the cookie. Account pause, token removal, and a Meta deletion callback were missing. |
| [Automations](app/api/automations/route.ts) and [matching](lib/automation-matching.ts) | Owner-scoped rule CRUD, comment matching, DM keywords, and story matching existed. P0 keeps these rules and their priority. |
| [Webhook](app/api/instagram/webhook/route.ts) | Signature verification existed with a bypass. Owner resolution could fall back across account tokens. DMs and story events lacked a persistent claim, and inbox processing stopped when there were zero active rules. |
| [Comment automation](lib/comment-automation.ts) and [sweep](app/api/cron/sweep-comments/route.ts) | Webhook, manual past-comment replies, and cron already shared an atomic claim. The rate-limit path dropped claims, so recurring sweeps could retry indefinitely. |
| [Live Inbox](app/api/inbox/messages/route.ts), [manual replies](lib/inbox-reply.ts), [media](app/api/instagram/media/route.ts), [stats](app/api/dashboard/stats/route.ts), [ice breakers](app/api/ice-breakers/route.ts), and [AI settings](app/api/groq/auto-reply/route.ts) | Routes existed. Several relied on request IDs with a service-role client. Inbox send skipped conversation ownership. AI auto-replies accepted a browser-configured destination for a server-side request. |
| [Supabase schema](schema.sql) | RLS was defined in SQL. Browser grants and bootstrap storage policies needed hardening, and deployed policy state could not be inferred from the repo. |

## Migration and rollback

1. Use an isolated staging project. For a new database, apply [schema.sql](schema.sql) first. For an existing database, apply [09-p0-security.sql](scripts/09-p0-security.sql) after confirming the base tables are present. Pause the old deployment and the comment sweep during the transition. Avoid applying the historical bootstrap SQL files to a running project.
2. Set `INSTAGRAM_TOKEN_ENCRYPTION_KEY` to 32 cryptographically random bytes encoded as 64 hex characters. Keep it server-side along with `INSTAGRAM_APP_SECRET`, optional `META_APP_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY`. Use Node 22 or newer so large numeric Meta account IDs can be read without rounding. Deploy with the staging callback origin and path registered in Meta.
3. The migration removes plaintext account credentials and cancels legacy queue rows carrying credentials. Existing accounts must reconnect. Rules and inbox history are retained. The `media` and `reels` buckets become private. Any operator-configured previous use of those buckets needs a separate check because the app has no active browser integration with them.
4. If the SQL migration errors, its transaction rolls back. If the application needs rollback after a successful migration, disable traffic and the sweep while rolling back to a compatible build. Pre-P0 builds cannot handle the new credentials and contain the old authorization gaps. Keep RLS and the revoked grants in place, and reconnect accounts after recovery or any encryption-key rotation. Purged plaintext tokens are intentionally unrecoverable from the live database.
5. Review historical database backup and platform request log retention separately. Configure request logging to redact OAuth callback queries and skip request bodies and Authorization headers.

Instagram's documented long-lived exchange places credentials in URL parameters. P0 uses the short-lived token from the form-body exchange, typically valid for about one hour. Verify expiry and reconnect in staging before treating unattended automations as launch-ready. The existing AI fallback accepts the first-party provider endpoints and a server-configured endpoint. Custom destinations outside that set are blocked, including previously saved URLs.

The send cap is 30 outbound Graph write attempts per account per minute, including sender actions and retry attempts. The sender rechecks the connection, pause state, expiry, and rule where applicable when reserving each request. A request already authorized when pause or disconnect takes effect can still finish. A confirmed Meta rate-limit rejection can be retried once. A timeout, unreadable response, or upstream failure leaves the event claimed. Inspect the recipient thread before choosing to send again. **Sign out** clears the browser session. **Disconnect Instagram** in Settings removes the credential and disables sending.

## Checks before release

- Run `npm test`. These cases use synthetic identities and a mocked Meta API. Run [check-p0-database.sql](scripts/check-p0-database.sql) on the isolated staging database to verify actual grants, RLS, RPC access, rate limits, and account deletion. The SQL fixtures roll back. [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Configure Meta's webhook and data deletion callback at `/api/instagram/webhook` and `/api/instagram/delete-data`. Verify the subscribed Instagram account and configured fields with Meta. Confirm that the signed deletion payload identifies the same login ID that OAuth returned. [Meta webhooks guide](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)
- Use two controlled Instagram tester accounts and separate browser sessions. Confirm A cannot read or mutate B's rules, inbox, or settings. With both accounts connected, submit one invalid signed event and verify no processing. Replay the same authentic test event and verify one outbound DM. Test comment-to-DM, a DM keyword, and a story reply with existing rules. For comment recovery, confirm Meta returns the media owner ID for the connected test Reel.
- Confirm an actual reply in the controlled recipient account's inbox or Message Requests. Verify that an inbound message appears with zero active rules and that a manual reply reaches the recipient. Verify expired access offers **Reconnect Instagram**. Pause and disconnect A, then confirm fresh events and manual sends do not produce replies from A while B continues working.
- Send a test data deletion request from Meta for a disposable tester. Check that its confirmation URL resolves, the stored data and token are gone, and the other account still works. Repeat the same signed request and check that it returns the same receipt.

P0 requires the real staging smoke test before release. P1 implementation and Meta review submission happen in later runs.
