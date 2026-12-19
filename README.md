<p align="center">
  <img src="public/icon.svg" width="110" alt="ICAI Batch Monitor Logo" />
</p>

<h1 align="center">ICAI Batch Monitor</h1>

<p align="center">
  Real-time ICITSS, AICITSS &amp; SPOM Exam batch and seat monitor for CA students, powered by Cloudflare Workers, Pages, interactive Telegram Bot, and ntfy push alerts.
</p>

<p align="center">
  <a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <a href="https://github.com/KPadol/icai-batch-monitor/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KPadol/icai-batch-monitor/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node >= 22" src="https://img.shields.io/badge/node-%3E%3D22-brightgreen">
  <a href="https://icai-batch-monitor.pages.dev"><img alt="Live App" src="https://img.shields.io/badge/live-icai--batch--monitor.pages.dev-0ea5e9"></a>
</p>

<p align="center">
  <img src="assets/social-preview.png" alt="ICAI Batch Monitor Preview" width="760" />
</p>

## Live Links

- **Web App:** https://icai-batch-monitor.pages.dev
- **Telegram Alert Channel:** https://t.me/icaibatchalerts
- **Interactive Telegram Bot:** https://t.me/icai_batch_monitor_bot

## Why ICAI Batch Monitor?

- **No manual refreshing:** ICAI's registration portal (`launchbatchdetail.aspx`) uses stateful ASP.NET WebForms postbacks without an official webhook or alert feed.
- **Instant seat-reopening catches:** Cancelled seats (`0 → >0`) get snapped up within minutes; the 2-minute Cloudflare Cron Trigger catches them automatically.
- **Zero-noise per-student alerts:** Every student tracks only their own cities, courses, and monitored batches in their personal Telegram Bot & `@icaibatchalerts`, while the backend deduplicates checks across all users.

## Features

- **Monitoring Batches in City (`+ Monitor City`):** Watch any `Region → City (POU) → Course` (or **All Courses in City**) for brand-new batch launches without false alarms on existing batches.
- **Currently Monitoring (Seat & Schedule Tracking):** Monitor one or multiple specific batches across cities with live seat counts, Start/End dates, and batch timings — get notified on `0 → >0` reopenings, seat drops, or full (`0`) status.
- **SPOM Exam Monitor (City & Test Centres):** Live tracking from [`spmt.icai.org`](https://spmt.icai.org/ICAI/LoginAction_showSlotDetails.action) across all Indian & international SPOM test centres — view open/full exam dates, click any date to inspect time-slot capacities, and get alerts when new slots open, reopen (`0 → >0`), change, or become full.
- **Interactive Telegram Bot (`@icai_batch_monitor_bot`):** 1-click linking (`Get Telegram Alerts ↗`), full in-bot Region → City → Course → Batch setup (`/start`, `/watch`, `/list`, `/stop`), `@icaibatchalerts` channel membership precondition gate, and instant confirmations on web changes.
- **Free Phone Push (`ntfy.sh`):** Zero-signup mobile notifications on Android/iOS via a private per-profile topic (`Phone Push (ntfy)`), triggered only when batches open or seats change.
- **Clean Minimalist UI & Multi-Device Sync:** Dark-mode interface polished via `/polishfrontend`, zero-login guest mode, `?p=<profile_id>` sync link, or salted SHA-256 `username + passcode` sign-in across phone and laptop.
- **Edge Speed & Resilience:** Parallelized course queries, 24-hour Edge SQLite + `localStorage` POU caching, and automatic `5xx` retry backoff.

## Architecture

```text
Student Browser ───────▶ Cloudflare Pages (icai-batch-monitor.pages.dev)
                                 │  Service Binding (/api/*)
                                 ▼
Telegram Bot / Cron ──▶ Cloudflare Worker (src/index.js)
  (every 2 mins)         ├── ASP.NET WebForms Scraper (src/icai.js) ──▶ ICAI Portal
                         ├── SQLite Durable Object (src/store.js)
                         └── Telegram Bot + ntfy.sh Push (src/notify.js, src/tgbot.js)
```

## Tech Stack

`Cloudflare Workers` · `Cloudflare Pages` · `Durable Objects (SQLite)` · `Telegram Bot API` · `ntfy.sh Push` · `HTML5 / CSS3 / Vanilla JS` · `Node Test Runner`

## Quick Start

### Prerequisites

- Node.js `>= 22.0.0` (see [`.nvmrc`](./.nvmrc))
- A Cloudflare account (`npx wrangler login`)

### Install & Run Locally

```bash
git clone https://github.com/KPadol/icai-batch-monitor.git
cd icai-batch-monitor
npm install
cp .env.example .dev.vars   # fill in ADMIN_KEY and optional Telegram values
npm run dev
```

### Run Syntax Checks & Tests

```bash
npm run lint
npm test
```

### Deploy to Cloudflare (Private Worker + Public Pages)

```bash
npx wrangler secret put ADMIN_KEY
npm run deploy
npm run deploy:pages
```

### SPOM India Relay on Vercel (`bom1` Mumbai)

Because `spmt.icai.org` blocks Cloudflare Workers' egress IPs directly, deploy the lightweight relay in [`relay/`](./relay) pinned to Vercel Mumbai (`bom1`) and configure `SPOM_PROXY_URL` + `SPOM_PROXY_KEY` as secrets on the Cloudflare Worker:

```bash
npx wrangler secret put SPOM_PROXY_URL   # https://<your-relay>.vercel.app/api/spom
npx wrangler secret put SPOM_PROXY_KEY
```

Alternatively, sync SPOM snapshots from any Indian IP via [`scripts/spom-sync.mjs`](./scripts/spom-sync.mjs):

```bash
ADMIN_KEY=your_admin_key node scripts/spom-sync.mjs --seed --loop
```

### Cloudflare Git Auto-Deploy

To have Cloudflare automatically build and deploy on every push to `main`:

- **Backend Worker (`icai-batch-monitor`):** In Cloudflare Dashboard → **Workers & Pages** → `icai-batch-monitor` → **Settings → Build → Connect Git repository** (`KPadol/icai-batch-monitor`, root `/`, deploy command `npx wrangler deploy`).
- **Frontend Pages (`icai-batch-monitor.pages.dev`):** Import `KPadol/icai-batch-monitor` in Cloudflare Pages with **Root directory** `pages`, **Build command** `node build.mjs`, **Build output directory** `dist`, and bind `MONITOR_WORKER` → `icai-batch-monitor`.

## Project Structure

```text
.
├── src/
│   ├── index.js      # Worker API router, Cron poller & Pages Service Binding target
│   ├── store.js      # Durable Object SQLite schema, caching & profile storage
│   ├── icai.js       # ASP.NET WebForms ViewState session & parallel GridView scraper
│   ├── spom.js       # ICAI SPOM portal scraper (states, cities, centres, dates & time slots)
│   ├── diff.js       # Snapshot diffing for new batches, SPOM exam slots & seat transitions
│   ├── notify.js     # Telegram Bot formatting, delivery & membership helpers
│   ├── tgbot.js      # Interactive Telegram inline menu & command handler
│   ├── auth.js       # Salted SHA-256 passcode hashing & handle normalization
│   └── vapid.js      # WebCrypto P-256 VAPID keypair helper (optional backend support)
├── public/           # Minimalist student dashboard, static assets & icons
├── pages/            # Cloudflare Pages config, build.mjs & /api/* Service Binding proxy
├── relay/            # Vercel Mumbai (bom1) serverless SPOM proxy (api/spom.js, vercel.json)
├── scripts/          # Optional local India SPOM sync helper (scripts/spom-sync.mjs)
├── tests/            # Node unit tests (npm test)
├── assets/           # Brand logos & social preview card
└── .github/          # CI workflow, Dependabot, PR & issue templates
```

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Code of Conduct](./CODE_OF_CONDUCT.md) before opening a pull request.

## Security

Please report security issues privately via [SECURITY.md](./SECURITY.md) — never open a public issue for vulnerabilities.

## License

Distributed under the MIT License. See [LICENSE](./LICENSE) for details.
