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
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional: your own Google OAuth client, for Connect Google (below) and Google sign-in |
| `EAGLE_MAIL_CMD` | optional: a program that sends mail (reads `{"to","subject","text"}` JSON on stdin); turns on emailed sign-in links |
| `EAGLE_SECRETS_KEY` | seals the model API key you save in Settings; keep it with your backups |

## Connect Google (Gmail, Calendar, Contacts)

Settings > Connect Google links one Google mailbox to your workspace: replies from your leads land in Accounts (matched by thread, then by
the sender's address), and agents can send through the mailbox; a send to a copilot account waits in Settings until you press Send. Sign-in
never asks for Gmail; Connect Google is its own consent (Google's [incremental authorization](https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth)).
The refresh token is stored encrypted with `EAGLE_SECRETS_KEY`; Disconnect revokes it at Google and deletes it.

You bring your own Google OAuth client, about five minutes (the same steps n8n and Cal.com give for their self-host Google apps):

1. Open [Google Cloud console](https://console.cloud.google.com/), create a project (or pick one).
2. **APIs & Services > Library**: enable the **Gmail API**, **Google Calendar API** and **People API**.
3. **APIs & Services > OAuth consent screen**: user type **External** (or **Internal** on Google Workspace), app name `Eagle Eye`, your email.
   Add the scopes `gmail.readonly`, `gmail.send`, `calendar.readonly`, `contacts.readonly`. Leave the app in **Testing** and add your own
   Google address under **Test users** (a Testing app needs no Google verification; its refresh tokens last 7 days, so press Connect Google again weekly, or publish the app).
4. **APIs & Services > Credentials > Create credentials > OAuth client ID**: type **Web application**. Authorized redirect URI:
   `<EAGLE_URL>/api/auth/callback/google`, for example `http://localhost:8798/api/auth/callback/google`. (The same URI serves Google sign-in.)
5. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then `docker compose up -d`.
6. In Eagle Eye: Settings > Connect Google, pick the mailbox, allow. New mail is read every 5 minutes (Sync now reads at once).

Agents send with a key that has `touches:write`: `POST /api/google/send` with `to`, `subject`, `body` and an `accountId` or `leadId`
(optional `threadId`, `inReplyTo` to answer in a thread). An account in autopilot mode sends at once (201); every other send is a draft (202)
until a signed-in person approves it.

## Your agents

Mint a write key for an agent and post leads to the REST API (see [`TENANT-API.md`](../eagle/server/TENANT-API.md)):

```bash
docker compose exec eagle node_modules/.bin/tsx src/keys-cli.ts mint my-agent --workspace <your workspace> --scopes leads:write,people:write,accounts:write,replies:write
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
