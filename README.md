<p align="center">
  <img src="public/icon.svg" width="110" alt="ICAI Batch Monitor Logo" />
</p>

<h1 align="center">ICAI Batch Monitor</h1>

<p align="center">
  Real-time ICITSS &amp; AICITSS batch launch and seat reopening monitor for CA students, powered by Cloudflare Workers, Pages, Web Push PWA, and an interactive Telegram Bot.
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

- **Web App (PWA):** https://icai-batch-monitor.pages.dev
- **Telegram Alert Channel:** https://t.me/icaibatchalerts
- **Interactive Telegram Bot:** https://t.me/icai_batch_monitor_bot

## Why ICAI Batch Monitor?

- **No manual refreshing:** ICAI's registration portal (`launchbatchdetail.aspx`) uses stateful ASP.NET WebForms postbacks without an official webhook or alert feed.
- **Instant seat-reopening catches:** Cancelled seats (`0 → >0`) get snapped up within minutes; the 2-minute Cloudflare Cron Trigger catches them automatically.
- **Zero-noise per-student alerts:** Every student tracks only their own cities, courses, and pinned batches across Web Push and Telegram, while the backend deduplicates checks across all users.

## Features

- **City + Course Watch:** Monitor any `Region → City (POU) → Course` (or **All Courses in City**) for brand-new batch launches without false alarms on existing batches.
- **Multi-Batch Seat Tracking ("To Monitor Batch"):** Pin one or multiple specific batches across cities to get notified on `0 → >0` reopenings, seat drops, or full (`0`) status.
- **Native Web Push PWA:** RFC 8291 encrypted VAPID Web Push directly to Android, Desktop, and iOS Home Screen PWAs.
- **Interactive Telegram Bot (`@icai_batch_monitor_bot`):** Full in-bot Region → City → Course → Batch setup (`/start`, `/watch`, `/list`, `/stop`), `@icaibatchalerts` channel membership precondition gate, and instant confirmations on web changes.
- **Multi-Device Student Profiles:** Zero-login guest mode, `?p=<profile_id>` sync link, or salted SHA-256 `username + passcode` sign-in across phone and laptop.
- **Edge Speed & Resilience:** Parallelized course queries, 24-hour Edge SQLite + `localStorage` POU caching, and automatic `5xx` retry backoff.

## Architecture

```text
Student Browser / PWA ──▶ Cloudflare Pages (icai-batch-monitor.pages.dev)
                                 │  Service Binding (/api/*)
                                 ▼
Telegram Bot / Cron ──▶ Cloudflare Worker (src/index.js)
  (every 2 mins)         ├── ASP.NET WebForms Scraper (src/icai.js) ──▶ ICAI Portal
                         ├── SQLite Durable Object (src/store.js)
                         └── VAPID Web Push + Telegram API (src/notify.js, src/tgbot.js)
```

## Tech Stack

`Cloudflare Workers` · `Cloudflare Pages` · `Durable Objects (SQLite)` · `Web Push (RFC 8291)` · `Telegram Bot API` · `HTML5 / CSS3 / Vanilla JS` · `Node Test Runner`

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

## Project Structure

```text
.
├── src/
│   ├── index.js      # Worker API router, Cron poller & Pages Service Binding target
│   ├── store.js      # Durable Object SQLite schema, caching & profile storage
│   ├── icai.js       # ASP.NET WebForms ViewState session & parallel GridView scraper
│   ├── diff.js       # Snapshot diffing for new batches & seat transitions
│   ├── notify.js     # VAPID Web Push & Telegram message/membership helpers
│   ├── tgbot.js      # Interactive Telegram inline menu & command handler
│   ├── auth.js       # Salted SHA-256 passcode hashing & handle normalization
│   └── vapid.js      # Native WebCrypto P-256 VAPID keypair generator
├── public/           # Installable PWA frontend, Service Worker & manifest
├── pages/            # Cloudflare Pages config & /api/* Service Binding proxy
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
