<p align="center">
  <img src="https://img.shields.io/github/stars/ayuuxh2/insta-p8?style=for-the-badge&color=facc15" alt="GitHub stars" />
  <img src="https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=for-the-badge&logo=supabase" alt="Supabase" />
  <a href="https://www.producthunt.com/products/instaauto?launch=instaauto"><img src="https://img.shields.io/badge/Product%20Hunt-Featured-DA552F?style=for-the-badge&logo=producthunt&logoColor=white" alt="Product Hunt" /></a>
  <a href="https://t.me/instagramautomationp8"><img src="https://img.shields.io/badge/Telegram-Join-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram" /></a>
</p>

<h1 align="center">InstaAuto</h1>

<p align="center">
  <strong>Free, open-source ManyChat alternative — self-hosted Instagram DM automation, comment-to-DM bot, story reply automation, AI auto-replies, and a live inbox.</strong>
</p>

<p align="center">
  Built with Next.js, Supabase, and the official Instagram Graph API. Automate Instagram comments, DMs, and lead generation without monthly SaaS fees or vendor lock-in.
</p>

<p align="center">
  <a href="#live-demo"><strong>Live Demo</strong></a> ·
  <a href="#video-setup-guide"><strong>Video Guide</strong></a> ·
  <a href="#self-hosting-setup"><strong>Self-Host</strong></a> ·
  <a href="#environment-variables"><strong>Env Vars</strong></a> ·
  <a href="#deploy-to-vercel"><strong>Deploy</strong></a> ·
  <a href="#faq"><strong>FAQ</strong></a>
</p>

---

## Live Demo

Test this free Instagram auto-DM and comment-to-DM bot in production before deploying:

- **Profile:** [@ayuuxh2](https://www.instagram.com/ayuuxh2/)
- **Comment-to-DM Bot:** Comment `link` on [this post](https://www.instagram.com/p/DWb3vuZDxm6/) → public reply + private DM
- **Instagram DM Keyword Bot:** Send `hello` in DMs → automated welcome reply
- **Story Reply Automation:** Reply `info` to an active story → automated DM

> Please don't spam the demo account.

---

## Video Setup Guide

Fork, configure your Meta app, and deploy your own self-hosted Instagram automation tool on Vercel + Supabase in under 18 minutes:

<p align="center">
  <a href="https://youtu.be/kIMQe__d37I" target="_blank">
    <img src="https://img.youtube.com/vi/kIMQe__d37I/0.jpg" alt="InstaAuto Self-Hosted Instagram Automation Setup Tutorial" width="600" />
  </a>
</p>

<p align="center">
  <a href="https://youtu.be/kIMQe__d37I" target="_blank"><strong>Watch the step-by-step setup tutorial on YouTube</strong></a>
</p>

---

## Features

- **Instagram Comment-to-DM Automation:** Automatically reply to Instagram post and reel comments with a public reply ("Check your DMs") and send a private DM with links, lead magnets, or rich cards. Supports specific posts, global keyword triggers, reply-all mode, and missed-comment recovery for the last 7 days.
- **Instagram DM Automation & Chatbot:** Multi-keyword DM auto-replies, button/postback payloads, rich response cards, and follow-gated locked content flows (with a 3-attempt cap).
- **Instagram Story Automation:** Auto-DM users on story replies, story mentions, and emoji reactions (per-story or global).
- **AI Instagram Auto-Replies:** Optional AI chatbot fallback when no keyword matches, with per-account personality prompts, recent conversation context, English/Hindi/Hinglish tone matching, typing indicators, and randomized delays via `/api/groq/chat`.
- **Instagram Ice Breakers & Live Inbox:** Sync up to 4 Instagram Ice Breakers, view full DM conversation history, and send manual replies from one dashboard.
- **Analytics Dashboard:** Track active triggers, audience reached, messages sent, and recent automation activity.

### Free ManyChat Alternative: InstaAuto vs. ManyChat

InstaAuto isn't trying to be a 1:1 clone of ManyChat's visual flow builder. It's an open-source, self-hosted Instagram automation base for creators, agencies, and developers who want full ownership without paying recurring SaaS fees.

| | ManyChat | InstaAuto |
|---|---:|---:|
| License | Closed source | MIT (Open source) |
| Hosting | SaaS only | Self-hosted (Vercel + Supabase) |
| Cost | Monthly subscription | Free tiers handle typical creator volume |
| Database | Vendor-managed | Your own Supabase Postgres |
| Extensibility | Limited | Full Next.js + API route access |

---

## Tech Stack & Architecture

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS · Supabase (Postgres + Storage) · Instagram Graph API v24.0 · Groq/OpenAI-compatible AI proxy · Vercel

```txt
Instagram User → Instagram Webhook → Next.js API Routes → Automation Matcher → Supabase → Graph API Reply
```

Key files:

```txt
app/api/instagram/callback    OAuth login + token exchange
app/api/instagram/webhook     DM, comment, and story webhook handler
app/api/instagram/media       Fetch user reels & posts
app/api/automations           Automation CRUD
app/api/ice-breakers          Ice Breaker management + IG sync
app/api/inbox                 Conversations, history, manual replies
app/api/groq                  AI auto-reply config + chat proxy
components/dashboard          Dashboard & automation builder UI
components/inbox              Live inbox UI
lib/supabase-server.ts        RLS-aware server client
lib/supabase-admin.ts         Service-role client (bypasses RLS)
lib/supabase-migrate.ts       Cold-start runtime migration runner
lib/unlock-tracking.ts        3-attempt follow-gate counter (RPC-backed)
lib/instagram-api.ts          sendCardDM, sendTextDM, buildFollowGateCard
schema.sql                    Canonical database schema
```

---

## Self-Hosting Setup

### 1. Fork or clone the repo

```bash
git clone https://github.com/ayuuxh2/insta-p8.git
cd insta-p8
```

### 2. Set up Supabase

Create a Supabase project and copy your **Project URL**, **Anon Key**, and **Service Role Key**.

#### Apply the schema
Open **Database → SQL Editor → New query**, paste the full contents of `schema.sql`, and run it.

`schema.sql` is idempotent (`IF NOT EXISTS`) and safe to re-run. While `lib/supabase-migrate.ts` self-heals tables/indexes on cold starts, running `schema.sql` once manually is required for RLS policies (`ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`) and RPCs (`bump_unlock_attempt`).

#### Schedule hourly cleanup (recommended)
Enable the `pg_cron` extension under **Database → Extensions**, then run:

```sql
SELECT cron.schedule(
  'purge-unlock-attempts',
  '0 * * * *',
  $$DELETE FROM public.unlock_attempts WHERE updated_at < NOW() - INTERVAL '24 hours'$$
);
```

#### Verify the install

```sql
-- Expected: 12 tables
SELECT count(*) FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE';

-- Expected: bump_unlock_attempt
SELECT proname FROM pg_proc WHERE proname = 'bump_unlock_attempt';
```

### 3. Configure a Meta Developer App

You need an **Instagram Business or Creator account** and a Meta Developer app with Instagram Login + Webhooks enabled using these scopes:

```txt
instagram_business_basic
instagram_business_manage_messages
instagram_business_manage_comments
```

---

## Environment Variables

Add these to your Vercel project settings:

| Variable | Required | Description |
|---|---:|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-only) |
| `NEXT_PUBLIC_INSTAGRAM_APP_ID` | Yes | Public Instagram app/client ID |
| `INSTAGRAM_APP_ID` | Yes | Server-side Instagram app ID |
| `INSTAGRAM_APP_SECRET` | Yes | Instagram app secret for OAuth token exchange |
| `NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI` | Yes | Production OAuth callback URL (`https://your-domain.com/api/instagram/callback`) |
| `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` | Yes | Token for Meta webhook verification |
| `GATEWAY_SECRET` | Optional | Secret for AI gateway proxy calls |
| `API_SECRET_KEY` | Optional | Internal secret for publishing hooks |
| `CRON_SECRET` | Optional | Secret for scheduled missed-comment recovery |

> Never expose `SUPABASE_SERVICE_ROLE_KEY`, `INSTAGRAM_APP_SECRET`, `API_SECRET_KEY`, or user access tokens on the client.

---

## Deploy to Vercel

1. Fork this repo and import it into Vercel.
2. Add the environment variables listed above.
3. Update your production OAuth redirect URI in the Meta Developer Console.
4. Point your Meta webhook callback URL to:
   ```txt
   https://your-domain.com/api/instagram/webhook
   ```
5. Deploy, connect your Instagram Business or Creator account, and test a DM + comment trigger from a second account.

### Missed Comment Recovery (Optional)

For active keyword automations on selected posts or reels, open **Review past comments** to manually send private replies to eligible comments from the last 7 days.

To automate this every 5 minutes via the included GitHub Actions workflow:
1. Set `CRON_SECRET` in both Vercel and your GitHub repository secrets.
2. Set the GitHub repository variable `COMMENT_SWEEP_URL` to your deployed base URL.

Webhooks, scheduled sweeps, and manual replies all deduplicate against `webhook_events` in Supabase.

---

## Hosted Web App (Beta)

Don't want to self-host? Request tester access to the hosted web app via [Telegram](https://t.me/instagramautomationp8). Because Meta restricts tester roles on unreviewed apps, access requires manual approval and an Instagram Business or Creator account.

---

## FAQ

**Is there a free open-source alternative to ManyChat for Instagram?**  
Yes. InstaAuto is a free, open-source ManyChat and Chatfuel alternative that you can self-host on Vercel and Supabase free tiers. It supports Instagram comment-to-DM funnels, keyword DM auto-replies, story automation, AI replies, and a live inbox.

**How do I automatically reply to Instagram comments with a DM for free?**  
Deploy InstaAuto to Vercel, connect your Instagram Business or Creator account via the official Instagram API, and set a trigger keyword (like `link`) on your post or reel. Whenever someone comments that keyword, InstaAuto posts a public reply and DMs them your link automatically.

**Is Instagram DM and comment automation allowed by Meta?**  
Yes. InstaAuto uses the official Instagram Graph API with Instagram Login. Every reply is triggered by a user-initiated comment, DM, or story interaction within Meta's messaging rules—no scraping or mass-DMing.

**Do I need a VPS or dedicated server to self-host this Instagram bot?**  
No. It runs on Vercel serverless functions + Supabase Postgres. Both free tiers comfortably cover a typical creator account.

---

## Roadmap

- [x] Public setup video
- [ ] One-click Vercel deploy button
- [ ] Docker setup
- [ ] Multi-account workspace support
- [ ] Provider-agnostic AI model selector
- [ ] Webhook event debugger
- [ ] Automation templates & JSON import/export

---

## Contributing & Community

PRs are welcome—good starting points are Docker support, API route tests, provider-agnostic AI config, and webhook logging.

- **Telegram:** [Join the community group](https://t.me/instagramautomationp8)

### Sponsors

Thanks to [@Divypratap93](https://github.com/Divypratap93) ($10 🇬🇧) for supporting the project.

---

## License

MIT — fork it, self-host it, customize it.
