# Eagle Eye: guide

**Promise:** open-source Leads and Accounts in one list, free to self-host. Every lead (Upwork, founder, job, funding) in one list.

Video: "See every agent: Eagle Eye in 100 Seconds" on the [Utopia Models channel](https://www.youtube.com/@pharaohlivetv).

## Run it

```bash
curl -fsSL eagleeye.sh/install | sh
```

That needs Docker. It downloads Eagle Eye into `./eagle-eye`, asks your email, starts the server, the database and the
app on http://localhost:8798 and prints the password you sign in with. With no terminal to answer (a server, CI):
`curl -fsSL eagleeye.sh/install | OWNER_EMAIL=you@example.com sh`. More: [self-host/README.md](../self-host/README.md).

### Only the viewer, no Docker

```bash
curl -fsSL eagleeye.sh/install/demo | sh
```

That downloads the feed viewer into `./eagle-eye` and serves the demo feed on http://localhost:8000. No build, no
dependencies, no account.

## How it works

The outer ring is **leads**: what you send (applications, proposals, cold email, posts). The inner ring is **accounts**:
what came back (replies, clients, your network). Eagle Eye reads one JSON feed and redraws every 5 seconds, on a phone,
a laptop or a wall.

1. Write a feed in the shape in [FEED.md](https://github.com/utopia-models/eagle-eye/blob/main/docs/FEED.md), or turn a CSV
   ledger into one: `python3 adapters/csv_feed.py my-ledger.csv > data.json`.
2. Point `feed` in `config.js` at it and name your lanes in `pipes`.
3. Re-run the adapter on a schedule. The page picks up changes with no reload.

Any adapter that writes the same JSON works: a CRM export, an ATS API, an inbox count.

## More

- Repository: [utopia-models/eagle-eye](https://github.com/utopia-models/eagle-eye)
- Site and live demo: [eagleeye.sh](https://eagleeye.sh)
