# AFIE — Live Integration Setup

This document covers the first-time local setup for the live intelligence pipeline.

---

## Architecture

```
React Frontend (Vite :5173)
        ↕ HTTP polling (useIntelligence hook)
Express API Server (:3001)
        ↕ JSON files
Engine Pipeline (scheduler → Pass1 → V2B → Pass2 → Brief)
        ↕ AI API calls
Anthropic Claude
```

---

## Prerequisites

- Node.js 18+
- An Anthropic API key ([console.anthropic.com](https://console.anthropic.com))
- Optional: A NewsAPI.org key ([newsapi.org](https://newsapi.org)) for wire services

---

## First-time setup

```bash
# 1. Clone or extract the project

# 2. Install frontend dependencies (React + Vite)
npm install

# 3. Install server dependencies
npm install --prefix . @anthropic-ai/sdk cors dotenv express fast-xml-parser concurrently

# 4. Create your environment file
cp server.env.example .env
# Edit .env and add your ANTHROPIC_API_KEY

# 5. Create the data directory structure
mkdir -p data/output data/stories data/briefs
```

---

## Running locally

### Full stack (recommended)
```bash
npm run dev:full
```
This starts Vite (port 5173) and the engine server (port 3001) together.

### Frontend only (UI development against existing output)
```bash
npm run dev
npm run server:api-only   # in a separate terminal
```

### Run the pipeline once (verify end-to-end)
```bash
npm run engine:once
```

### Dry run (collection only, no AI calls — for testing sources)
```bash
npm run engine:dry
```

---

## Pipeline stages

| Stage | What happens |
|---|---|
| **Collecting** | RSS feeds and NewsAPI sources are fetched |
| **Analysing** | Articles are cleaned, deduplicated, clustered, and facts extracted via AI |
| **Enriching** | V2B enrichment gatekeeper decides which stories need additional evidence |
| **Generating Brief** | V2A synthesises all stories into the Morning Intelligence Brief |
| **Completed** | Output written to `data/output/latest.json` |

The pipeline runs on the interval configured in Settings (default: 15 minutes).

---

## Verifying the pipeline

1. Start the server: `npm run engine:once`
2. Watch the console for each stage
3. After completion, check `data/output/latest.json`
4. Start the frontend: `npm run dev` — stories should appear in the Feed

---

## Troubleshooting

**"API server unreachable"** — The Express server is not running. Run `npm run server` in a separate terminal.

**"ANTHROPIC_API_KEY is not set"** — Check your `.env` file. The key must start with `sk-ant-`.

**"No articles collected"** — RSS sources may be rate-limited or temporarily unavailable. Try `npm run engine:dry` to test collection without AI calls.

**Frontend shows loading indefinitely** — Check browser console for CORS errors. Ensure the server is running on port 3001.

---

## Settings

Open the Settings screen in the UI to configure:
- **Watchlist** — assets AFIE monitors
- **News Sources** — enable/disable individual sources
- **AI Providers** — switch API keys, enable fallback
- **Evidence Enrichment** — configure V2B triggers
- **Engine** — collection interval, article age window

Settings are saved to both `localStorage` (UI state) and `data/settings.json` (engine reads this on next run).

---

## Deployment (after local validation)

Once the pipeline works locally, deployment options include:

| Platform | How |
|---|---|
| **VPS/server** | `npm run server` as a systemd service or PM2 process |
| **Railway/Render** | Push repo, set env vars, `npm run server` as start command |
| **Netlify Functions** | Convert API endpoints to serverless functions, engine as scheduled function |
| **Cloudflare Workers** | Edge deployment for the API, Durable Objects for storage |

The storage layer (`StorageWriter`, `StoryStore`) is isolated — swap to any database by modifying those two files.
