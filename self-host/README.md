# Eagle Eye, self-hosted

Run Eagle Eye (Postgres 18 and the server, which also serves the app) on your own machine with Docker. Apache-2.0, free.
The layout is the one Twenty and Supabase use for their own self-host: one compose file, one `.env`, generated secrets.

One command (checks Docker, downloads the repo, asks your email, starts it, prints your sign-in):

```bash
curl -fsSL https://raw.githubusercontent.com/utopia-models/eagle-eye/main/self-host/install.sh | sh
```

Or by hand:

```bash
git clone https://github.com/utopia-models/eagle-eye
cd eagle-eye/self-host
./init.sh you@example.com     # writes .env with fresh secrets and prints your password
docker compose up -d          # first start: a few minutes (builds the image, then runs the migrations)
```

Open **http://localhost:8798** and sign in with the email and password `init.sh` printed. You land in your own
workspace with every feature on and a few made-up sample leads to click through (delete them in the app; `EAGLE_SAMPLE_DATA=0` in `.env` starts empty). No Google account, mail server or other service is needed.

Needs Docker with Compose v2 and about 1 GB of free memory. Nothing else: no Node, no Postgres on the host.

## What runs

| Service | What it is |
|---|---|
| `db` | `postgres:18`, data in the `eagle-db` volume. On its first start `db/10-eagle-roles.sh` creates the `eagleeye` database and its roles: `eagleeye_owner` (logs in, owns the schema, runs migrations) and `eagle_app` (serves each request under row-level security). Neither is a superuser. |
| `eagle` | eagle-server (REST + SSE API, worker, the app) on port 8798, built from `../server` and `../ui/static`. On every start it runs the migrations and makes sure the owner account from `.env` exists. |

Sign-up is closed: the one account is `OWNER_EMAIL` with `OWNER_PASSWORD`. To change the password, edit
`OWNER_PASSWORD` in `.env` and run `docker compose up -d` again.

## Settings

Everything is in `.env`; [`.env.example`](.env.example) lists each variable with what it does. Never start with the
placeholder values: `init.sh` replaces every secret with a random one, and `.env` stays out of git.

| Variable | What |
|---|---|
| `OWNER_EMAIL`, `OWNER_NAME`, `OWNER_PASSWORD` | the account that signs in |
| `EAGLE_URL` | the address people open; behind your own domain set `EAGLE_URL=https://crm.example.com` |
| `EAGLE_BIND`, `EAGLE_PORT` | where the port is published; `127.0.0.1` (default) keeps it on this machine. Put HTTPS in front before you use `0.0.0.0`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional: Google sign-in with your own OAuth client |
| `EAGLE_MAIL_CMD` | optional: a program that sends mail (reads `{"to","subject","text"}` JSON on stdin); turns on emailed sign-in links |
| `EAGLE_SECRETS_KEY` | seals the model API key you save in Settings; keep it with your backups |

## Your agents

Mint a write key for an agent and post leads to the REST API (see [`TENANT-API.md`](../eagle/server/TENANT-API.md)):

```bash
docker compose exec eagle node_modules/.bin/tsx src/keys-cli.ts mint my-agent --workspace <your workspace> --scopes leads:write,people:write
```

Your workspace name is on `http://localhost:8798/api/app/state` once you are signed in.

## Update, back up, remove

```bash
git pull && docker compose up -d --build                         # update; migrations run on start
docker compose exec db pg_dump -U postgres eagleeye > backup.sql  # back up (keep .env with it)
docker compose down          # stop (data stays in the volume);  docker compose down -v  also deletes the data
```

## Have us run it

Most people would rather not run servers. **Pro, $23/mo:** we host Eagle Eye for you, no setup.
**Full Service, from $500/mo:** we search contracts and jobs with Eagle Eye for you; you only take the calls. [utopiamodels.ai/eagle](https://utopiamodels.ai/eagle)
