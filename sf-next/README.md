# SF CAPITAL FX — Next.js + Supabase + Upstash Signal Platform (`sf-next`)

Zero/low-cost serverless automated Forex, Metals, and Crypto signal platform for **SF CAPITAL FX**.

## Architecture

```
TradingView Pine Script
  │  POST /api/webhooks/tradingview
  ▼
Hardened Webhook API (Next.js App Router)
  ├─ Constant-time token check (crypto.timingSafeEqual via SHA-256)
  ├─ Anti-replay timestamp skew check (|server_now - timestamp| <= 15s)
  ├─ Strict Zod payload validation + price ordering
  ▼
Upstash Redis REST (SET sf:idem:<key> 1 NX EX 86400 + per-IP rate limit)
  ▼
Supabase PostgreSQL (`signals`, `profiles`, `site_settings`, `signal_events` + RLS)
  ├─▶ Telegram Bot API (HTML message + exponential backoff + reply threading)
  └─▶ Live Dark & Gold Dashboard (Supabase Realtime on `signal_events` + server-masked `/api/signals`)

Background Tracker (`GET /api/cron/track-signals`)
  └─▶ Twelve Data API -> evaluates open signals -> optimistic DB update + Telegram reply
```

---

## Step-by-Step Free-Tier Deployment Guide

### 1. Supabase (Database, Auth & Realtime)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** and run [`supabase/migrations/001_schema.sql`](supabase/migrations/001_schema.sql).
   - Creates `profiles`, `signals`, `site_settings`, and `signal_events`.
   - Enables Row-Level Security (RLS) so `FREE` and anonymous users cannot read `is_premium = true` rows directly, and never exposes `idempotency_key` or `telegram_message_id`.
   - Enables Supabase Realtime on the price-free `signal_events` table.
3. Optional 1-minute TP/SL cron (free tier): Enable `pg_cron` and `pg_net` under **Database → Extensions**, save your `CRON_SECRET` in Supabase Vault, and run [`supabase/optional_cron.sql`](supabase/optional_cron.sql).
4. Copy `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from **Project Settings → API**.

### 2. Upstash Redis (Idempotency & Rate Limiting)
1. Create a free Redis database at [upstash.com](https://upstash.com).
2. Copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

### 3. Telegram Bot & Channel
1. Create a bot via `@BotFather` and copy `TELEGRAM_BOT_TOKEN`.
2. Add the bot as an Administrator (with **Post Messages**) in your target group/channel and set `TELEGRAM_CHAT_ID` (e.g., `@yourchannel` or `-100...`).

### 4. Twelve Data (Price Feed for Auto TP/SL Tracker)
1. Get a free API key at [twelvedata.com](https://twelvedata.com).
2. Set `TWELVE_DATA_API_KEY`.

### 5. Deploy on Vercel (Zero-Cost Hobby Plan)
1. Import the GitHub repository into Vercel and set **Root Directory** to `sf-next`.
2. Add all environment variables from [`.env.example`](.env.example):
   - `WEBHOOK_SECRET` (minimum 16 characters)
   - `CRON_SECRET` (minimum 16 characters)
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_CHAT_ID`
   - `TWELVE_DATA_API_KEY`
   - `SITE_URL`
3. Deploy. (`vercel.json` also registers a daily cron fallback for `/api/cron/track-signals`; pair with `supabase/optional_cron.sql` for 1-minute tracking on Vercel Hobby.)

### 6. TradingView Pine Script Setup
1. Open TradingView **Pine Editor**, paste [`tradingview/SF_Capital_Webhook.pine`](tradingview/SF_Capital_Webhook.pine), save, and add to chart.
2. Open the indicator settings and paste your `WEBHOOK_SECRET` into **Webhook Token**.
3. Create an Alert:
   - **Condition**: `SF CAPITAL FX — Webhook Signals (Next.js API)` → **`Any alert() function call`**
   - **Webhook URL**: `https://YOUR_DOMAIN/api/webhooks/tradingview`

---

## Local Development & Verification

```bash
cd sf-next
cp .env.example .env.local
# Fill in your env vars in .env.local

npm install
npm run typecheck
npm test
npm run dev
```

### Sample Webhook Test (`curl`)

Replace `<WEBHOOK_SECRET>`, `<CURRENT_UNIX_MS>`, and `YOUR_DOMAIN`:

```bash
curl -X POST "https://YOUR_DOMAIN/api/webhooks/tradingview" \
  -H "Content-Type: application/json" \
  -d '{
    "token": "<WEBHOOK_SECRET>",
    "idempotency_key": "XAUUSD_15_1734000000_BUY",
    "timestamp": '"$(date +%s000)"',
    "pair": "XAUUSD",
    "side": "BUY",
    "tf": "15M",
    "entry": 2650.50,
    "sl": 2642.00,
    "tp1": 2658.00,
    "tp2": 2665.00,
    "tp3": 2675.00,
    "is_premium": true
  }'
```
