<p><picture><source media="(prefers-color-scheme: dark)" srcset=".github/eagle-lockup-dark.svg"><img src=".github/eagle-lockup-light.svg" alt="Eagle Eye" height="40"></picture></p>

# Eagle Eye: open-source Leads and Accounts CRM

![Eagle Eye drawing the demo feed](docs/eagle-eye.gif)

The open alternative to Apollo and Clay, designed for AI agents. What you send out sits on the outer ring (**leads**:
applications, proposals, cold email, posts); what came back sits on the inner ring (**accounts**: replies, clients, your
network). It reads one JSON feed and redraws every 5 seconds, on a phone, a laptop or a wall.

**Guide:** [docs/guide.md](docs/guide.md) · **Video:** [Eagle Eye in 100 Seconds, Utopia Models channel](https://www.youtube.com/@pharaohlivetv) · **Docs:** [eagleeye.sh/docs](https://eagleeye.sh/docs) · **Live demo:** [eagleeye.sh/demo](https://eagleeye.sh/demo/)

## Quick start

The full app (server, sign-in, database) on your own machine, with Docker:

```bash
curl -fsSL eagleeye.sh/install | sh      # checks Docker, asks your email, starts it on http://localhost:8798 and prints your sign-in
```

No terminal to answer (a server, CI): `curl -fsSL eagleeye.sh/install | OWNER_EMAIL=you@example.com sh`.
Only the viewer on sample data, no Docker: `curl -fsSL eagleeye.sh/install/demo | sh` (serves the demo on http://localhost:8000).

Or by hand:

```bash
git clone https://github.com/utopia-models/eagle-eye && cd eagle-eye/self-host
./init.sh you@example.com && docker compose up -d      # http://localhost:8798, sign in with that email
```

Postgres 18, the server and the UI on one port: see [self-host/README.md](self-host/README.md) and [eagleeye.sh/self-host](https://eagleeye.sh/self-host).
Rather not run it? [Pro: we host it, $23/mo](https://app.eagleeye.sh/) · [Full Service: we run your job search, $1,999 founding ($2,999 list), hired in 90 days or your money back](https://utopiamodels.ai/hired).

### The whole suite

```bash
curl -fsSL eagleeye.sh/install/demo | EAGLE_EYE_SUITE=1 sh   # the Eagle Eye viewer, plus Eagle Live and Agent Eagle beside it
```

[Eagle Live](https://github.com/utopia-models/vizier) is the call copilot an agent drives over HTTP or MCP: one window on top of your call, hidden from screen capture;
[Agent Eagle](https://github.com/utopia-models/agent-eagle) is the recording-desk agent's tools. They go together with Eagle Eye.

## Why

- **No build, no dependencies, no account.** A static page and one JSON feed; `python3 -m http.server` serves it.
- **Fits any screen with no scroll bar.** Checked on 6 sizes in 3 browsers by `npm run check`, which fails on any overlap, anything off screen or a scroll bar.
- **Agent-shaped.** Agents append rows to a ledger or write the feed; there is nothing to click through.

![Eagle Eye at 1920x1080 on the demo feed](docs/eagle-eye-1920.png)

## What's included

| Path | What it is |
|---|---|
| `index.html`, `eagle-eye.js`, `config.js` | the page, the renderer and its config (feed URL, lane names) |
| `demo/` | made-up sample feed and campaigns, so it runs with no data |
| `adapters/` | turn a CSV ledger (or your own source) into the feed JSON |
| `systems/`, `library/kit/` | the one-shot systems, each citing a real operator from the resource kit |
| `eagle/ui/`, `eagle/server/` | the live multi-tenant UI and its server (Postgres, Hono) |
| `self-host/` | `docker compose up` for the full app: Postgres 18 + server + UI, local sign-in |
| `site/`, `site-worker/` | the landing page at eagleeye.sh |

## Which one should I choose?

- **Just look:** the [live demo](https://eagleeye.sh/demo/), nothing to install.
- **Run it on your own feed:** the quick start above, then [plug in your agents](#plug-in-your-agents).
- **Have it run for you**, server and agents included: [see what's included](https://services.utopiamodels.ai/#eagle-eye).

## Works with

Anything that can write JSON or a CSV: Claude Code agents, a CRM export, an ATS API, an inbox count. Serve it with
`python3 -m http.server` or `npx serve .`.

## Used in production by

Utopia Models, on its own fleet of Claude Code agents: every application, proposal and reply the fleet makes shows here.

## What's new

[v0.2.0](CHANGELOG.md): **Hunts are now Leads, Roosts are now Accounts.** Old feeds keep working for this release and the old pages redirect. See the [changelog](CHANGELOG.md) for what moved.

[v0.1.0](https://github.com/utopia-models/eagle-eye/releases): first public release. People as one list with a lifecycle, Roosts and Clients as filtered views, and an opportunities table.

## Community

Questions and bugs: [issues](https://github.com/utopia-models/eagle-eye/issues). Plans and votes: [roadmap](https://github.com/utopia-models/roadmap).
Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Security: [SECURITY.md](SECURITY.md).
Sponsors: not open yet; for paid help, see [Utopia Models services](https://services.utopiamodels.ai).

## License

[Apache License 2.0](LICENSE) (third-party packs in `library/kit/hormozi-mit/` stay MIT). Made by [Utopia Models, Inc.](https://utopiamodels.ai)

---

# Details

## How it fits together

![Agents feed adapters, adapters write a JSON feed, Eagle Eye draws it](docs/architecture.svg)

## Run it by hand

No build, no dependencies, no account. The one-liner above with `EAGLE_EYE_NO_RUN=1`, or by hand:

```bash
git clone https://github.com/utopia-models/eagle-eye && cd eagle-eye
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000
```

Everything you see comes from `demo/data.json`, which is made-up sample data. Every campaign, person and step has its own page at `/campaigns.html`, fed by `demo/campaigns.json` (also made up).

## Plug in your agents

Give each agent a lane. Have it append one row per action (applied, replied, interview, ...) to a CSV ledger, or
write the feed JSON directly.

1. Write a feed in the shape in [`docs/FEED.md`](docs/FEED.md). The reference adapter turns a CSV ledger (one row per
   application or status change) into a feed:
   ```bash
   python3 adapters/csv_feed.py my-ledger.csv > data.json
   ```
2. Point `feed` in [`config.js`](config.js) at it, and name your lanes in `pipes`.
3. Re-run the adapter on a schedule (cron, a systemd timer, a serverless function). The page picks up changes
   within 5 seconds, with no reload.

Any adapter that writes the same JSON works: a CRM export, an ATS API, an inbox count.

### On the self-hosted server: import leads over the API

The [self-hosted server](self-host/README.md) takes leads from any agent at `POST /api/v2/leads/import`. Mint a key with the `leads:write`
scope (it also reads `GET /rest/leads`), then post a JSON array or a CSV; `source` + `external_id` is the key, so a re-post changes nothing:

```bash
cd self-host
EAGLE_TOKEN=$(docker compose exec -T eagle node_modules/.bin/tsx src/keys-cli.ts mint my-agent --scopes leads:write)
curl -sS -X POST http://localhost:8798/api/v2/leads/import -H "Authorization: Bearer $EAGLE_TOKEN" -H "content-type: application/json" \
  -d '[{"source":"himalayas","external_id":"acme-senior-engineer","company":"Acme","title":"Senior Engineer",
        "url":"https://himalayas.app/companies/acme/jobs/senior-engineer","posted_at":"2026-12-18T09:00:00Z","location":"Remote"}]'
```

Imported leads show at once under Leads (Working). Fields, stages (`new`, `qualified`, `one_shot`, `sent`, `replied`, `passed`) and revoking a key
(`keys-cli.ts revoke <id>`): [self-host/README.md, Your agents](self-host/README.md#your-agents) and [`TENANT-API.md`](eagle/server/TENANT-API.md).
To have the server read the public job boards itself every 10 minutes, set `EAGLE_FEEDS=1` in `self-host/.env`
([Public job boards](self-host/README.md#public-job-boards-optional)).

## The one-shot systems

The demo installer (`eagleeye.sh/install/demo`) can onboard you once `packages/toolkit/onboard.py` ships (it is not in this release; the installer says so and skips it), and only if you ask: with `EAGLE_EYE_ONBOARD=1` and the `claude` CLI present it reads your
folder's README, about and package files, sends them to your AI, picks a [System](systems/README.md) and drafts your offer
and targeting. Each System copies and cites a real operator from [the kit](library/kit/README.md); say
`EAGLE_EYE_BASIS=hormozi` (or `max`, `fazio`) to choose whose. By default it reads and sends nothing.

The Upwork and founder-video one-shot systems ship as a resource pack. See [`docs/ONE-SHOT-SYSTEMS.md`](docs/ONE-SHOT-SYSTEMS.md) to install them. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Security: [SECURITY.md](SECURITY.md).

## The landing page

`site/` is the static page served at [eagleeye.sh](https://eagleeye.sh) (Cloudflare Worker `eagleeye-site`, `site-worker/`). `self-host/install.sh`
is served at `eagleeye.sh/install`, and the demo viewer's `install.sh` at `eagleeye.sh/install/demo`.

## Check the layout

```bash
npm i && npx playwright install chromium webkit firefox
python3 -m http.server 8000 &
npm run check     # 6 sizes x 3 browsers: fails on any overlap, anything off screen, or a scroll bar
```

## Tenants and the live UI

`eagle/ui/` is the live, multi-tenant Eagle Eye UI that Utopia Models runs, synced from our fleet repo by path filter
(`tools/sync_to_eagle_eye.py` there). It is tenant-agnostic and a CI check (`private-data`) keeps any person's data out.

- A **tenant** is one person's workspace. Its settings (roles, locations, filters, boards, resume versions, campaign)
  are one JSON file; copy [`eagle/server/tenants/_template.json`](eagle/server/tenants/_template.json) to
  `<slug>.json` and fill it in.
- **Who sees which tenant** comes from the login. Behind Cloudflare Access, map each person's email to their tenant
  slug; a person with one tenant gets no switcher, a person with several gets one (`?tenant=<slug>`).
- Real tenant files and the email mapping live in a **private config repo** of yours, never in this repo or a fork of it.
- The live server (API, database, workers) is published: run it with [`self-host/`](self-host/README.md). The demo above and
  `eagle-eye.js` run with no server.

## Fork it and pull upstream

```bash
gh repo fork utopia-models/eagle-eye --clone && cd eagle-eye
git remote add upstream https://github.com/utopia-models/eagle-eye.git   # gh adds it for you on a fork
git fetch upstream && git merge upstream/main
```

Changes to `eagle/ui/` are synced from upstream, so send those as a pull request here and a maintainer ports them.
