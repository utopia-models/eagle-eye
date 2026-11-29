# Eagle Eye

![Eagle Eye drawing the demo feed](docs/eagle-eye.gif)

## The #1 Open-Source Networking Machine

The open alternative to Apollo and Clay, designed for AI agents. Eagle Eye puts your whole
network on one screen: what you send out sits on the outer ring (**hunts**: applications, proposals, cold email, posts), and what came
back sits on the inner ring (**roosts**: replies, clients, your network). It reads one JSON feed and redraws every 5
seconds, on a phone, a laptop or a wall.

```bash
curl -fsSL eagleeye.sh/install | sh
```

That downloads Eagle Eye into `./eagle-eye` and serves the demo on http://localhost:8000. Site: [eagleeye.sh](https://eagleeye.sh). Docs: [eagleeye.sh/docs](https://eagleeye.sh/docs).
Live demo: [eagleeye.sh/demo](https://eagleeye.sh/demo/). Want it run for you, server and agents included?
[See what's included](https://services.utopiamodels.ai/#eagle-eye).

It fits whatever screen it is on, with no scroll bar: a phone, a laptop, a 1080p wall, an ultrawide, or half of a
desk. At every size HUNTS and ROOSTS sit side by side on top, and the eye takes the room below them.

![Eagle Eye at 1920x1080 on the demo feed](docs/eagle-eye-1920.png)

## How it fits together

![Agents feed adapters, adapters write a JSON feed, Eagle Eye draws it](docs/architecture.svg)

## Run it on the demo feed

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

## The one-shot systems

The installer onboards you with no questions: if the `claude` CLI is present it reads your folder's README, about and
package files, picks a [System](systems/README.md) and drafts your offer and targeting. Each System copies and cites a
real operator from [the kit](library/kit/README.md); say `EAGLE_EYE_BASIS=hormozi` (or `max`, `fazio`) to choose whose.
It sends nothing: no sender ships yet. `EAGLE_EYE_NO_RUN=1` skips it.

The Upwork and founder-video one-shot systems ship as a resource pack. See [`docs/ONE-SHOT-SYSTEMS.md`](docs/ONE-SHOT-SYSTEMS.md) to install them. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Security: [SECURITY.md](SECURITY.md).

## The landing page

`site/` is the static page served at [eagleeye.sh](https://eagleeye.sh) (Cloudflare Worker `eagleeye-site`, `site-worker/`). `install.sh`
is served at `eagleeye.sh/install`.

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
- The live server (API, database, workers) is not published yet: it is being made generic first. The demo above and
  `eagle-eye.js` run with no server.

## Fork it and pull upstream

```bash
gh repo fork utopia-models/eagle-eye --clone && cd eagle-eye
git remote add upstream https://github.com/utopia-models/eagle-eye.git   # gh adds it for you on a fork
git fetch upstream && git merge upstream/main
```

Changes to `eagle/ui/` are synced from upstream, so send those as a pull request here and a maintainer ports them.

## Where it comes from

Eagle Eye is the screen Utopia Models watches its own fleet of Claude Code agents on, released with the UI and a
demo feed only. No real data and no credentials ship in this repository.

Licensed under the [Apache License 2.0](LICENSE) (third-party packs in `library/kit/hormozi-mit/` stay MIT). Made by [Utopia Models, Inc.](https://utopiamodels.ai)
