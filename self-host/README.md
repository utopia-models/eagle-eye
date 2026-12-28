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
| `EAGLE_BIND`, `EAGLE_PORT` | where the port is published; `127.0.0.1` (default) keeps it on this machine. Another port: `EAGLE_PORT=9000 ./init.sh you@example.com` writes the port and `EAGLE_URL` together. Put HTTPS in front before you use `0.0.0.0`. |
| `EAGLE_FEEDS` | optional: `1` polls the public job boards every 10 minutes into Leads (below, Public job boards); `0` (default) adds only what your agents import |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional: your own Google OAuth client, for Connect Google (below) and Google sign-in |
| `EAGLE_MAIL_CMD` | optional: a program that sends mail (reads `{"to","subject","text"}` JSON on stdin); turns on emailed sign-in links |
| `EAGLE_SECRETS_KEY` | seals the model API key you save in Settings; keep it with your backups |

## Connect Google (Gmail, Calendar, Contacts)

Settings > Connect Google links one Google mailbox to your workspace: replies from your leads land in Accounts (matched by thread, then by
the sender's address), and your agent's campaigns send through the mailbox on their own: nothing waits for you to press Send. Sign-in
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
(optional `threadId`, `inReplyTo` to answer in a thread, `sendAt` to schedule it, and `followups`: up to five `{ "afterDays": 3, "body": "..." }`
steps sent in the same thread). It sends at once (201) or queues it for its time (202), and the worker sends every due step every 5 minutes.
The safety limits hold at every send:

- **Daily cap per mailbox**: 25 emails a day by default (`send_limits`); at the cap a step waits for the next free slot.
- **Stop on reply**: a reply from the lead or account cancels the rest of that campaign.
- **Bounce**: a delivery failure in the thread marks the email bounced and cancels the rest; 3 or more bounces that are 5% or more of a
  week's sends pause all sending (the bounce brake) until you press Resume.

Settings > Connect Google has **Pause sending** / **Resume sending** for the whole mailbox (`PUT /api/settings/google/sending {"paused": true}`),
and `POST /api/google/campaigns/<id>/pause` (or `/resume`) pauses one campaign. **Review each email first** is an opt-in, off by default
(`{"review": true}`): while it is on, every new email is a draft (202) until a signed-in person presses Send.

## Your agents

An agent (a script, a cron job, Claude Code, n8n) writes leads with an API key. Mint one inside the container; with no `--workspace` it is
your workspace (the one `OWNER_EMAIL` signs in to). The token prints once:

```bash
docker compose exec eagle node_modules/.bin/tsx src/keys-cli.ts mint my-agent --scopes leads:write
```

Scopes are `<object>:read` or `<object>:write` (write includes read); the object is the name in the path, so `/rest/people` needs `people:...`.
`*` grants everything. The ones an agent uses:

| Scope | Lets the key |
|---|---|
| `leads:write` | import leads (`POST /api/v2/leads/import`) and read them (`GET /rest/leads`, `GET /api/v2/leads`) |
| `people:write`, `accounts:write` | add the person and the account a reply belongs to (`POST /rest/people?upsert=true`, `POST /rest/accounts?upsert=true`) |
| `replies:write` | file a reply from a person (`POST /rest/replies`); Connect Google files email replies by itself |
| `touches:write` | record a message you sent (`POST /rest/touches`: `channel`, `status: "sent"`, `sentAt`, `details.subject`, `details.body`) |
| `nextSteps:write` | set the next step an account shows (`POST /rest/nextSteps`: `accountId`, `what`, `dueAt`, `owner`) |
| `accountInterviews:write` | put an interview and its prep on an account (`POST /rest/accountInterviews`: `accountId`, `company`, `role`, `startsAt`, `prep`) |
| `deals:write` | track a deal on an account (`POST /rest/deals`) |

A key for an agent that does all of that: `--scopes leads:write,people:write,accounts:write,replies:write,touches:write,nextSteps:write,accountInterviews:write`.
Each account has a page at `/account/?a=<account id or name>`: its email and other threads (your replies and touches), the company, and the Prep of each interview.

**Import leads**: `POST /api/v2/leads/import` takes a JSON array (or `{"leads": [...]}`, or a CSV with a header row), up to 1,000 rows per call:

```bash
curl -sS -X POST http://localhost:8798/api/v2/leads/import \
  -H "Authorization: Bearer $EAGLE_TOKEN" -H "content-type: application/json" \
  -d '[{"source":"himalayas","external_id":"acme-senior-engineer","company":"Acme","title":"Senior Engineer",
        "url":"https://himalayas.app/companies/acme/jobs/senior-engineer","posted_at":"2026-12-18T09:00:00Z",
        "location":"Remote","description":"optional: the post text, read by your job rules"}]'
# {"received":1,"created":1,"updated":0,"unchanged":0,"failed":0,"rows":[{"index":0,"status":"created","id":"..."}]}
```

`source`, `external_id` and `company` are required; `source` + `external_id` is the row's key, so posting the same rows again changes nothing.
A lead is one company: a second post at a company that already has a lead adds that role to the same lead (the response gives the same `id`).
Optional: `title`, `url`, `posted_at`, `location`, `description`, `domain`, `fit` (0-100), `notes`, `contact_name`, `contact_email`, `contact_title`,
and `stage`: `new` (default), `qualified`, `one_shot`, `sent`, `replied`, `passed`. Mark a lead you have contacted with `"stage":"sent"` (same
`source` + `external_id`). Imported leads show at once under Leads (Working) and in the Settings and Data counts. The full API: `http://localhost:8798/api/v2/docs`.

**Revoke a key**: the mint line prints `minted key <id>`; revoke it with

```bash
docker compose exec eagle node_modules/.bin/tsx src/keys-cli.ts revoke <id>
```

## Public job boards (optional)

Set `EAGLE_FEEDS=1` in `.env` and run `docker compose up -d`. Every 10 minutes the server reads the public boards (Remotive, Himalayas,
We Work Remotely, RemoteOK, Arbeitnow, Jobicy, Hacker News "Who is hiring", and public Greenhouse, Lever and Ashby boards), scores each post
against the roles and locations in Settings, and adds the fitting ones to Leads (at most 40 a run). Set your roles first: with no roles
nothing is added. Settings > Job boards and filters pauses it again without a restart. `docker compose logs eagle | grep public-feed` shows each run.

## Update, back up, remove

```bash
# update, installed with eagleeye.sh/install (no .git): run from the folder that holds eagle-eye/; the backup name is new each time,
# so the installer reuses the newest .env (same sign-in, same database password); migrations run on start
b=eagle-eye.old-$(date +%Y%m%d-%H%M%S) && mv eagle-eye "$b" && curl -fsSL eagleeye.sh/install | EAGLE_EYE_ENV="$b/self-host/.env" sh
git pull && docker compose up -d --build                         # update, cloned with git
docker compose exec db pg_dump -U postgres eagleeye > backup.sql  # back up (keep .env with it)
docker compose down          # stop (data stays in the volume);  docker compose down -v  also deletes the data
```

## Have us run it

Most people would rather not run servers. **Pro, $23/mo:** we host Eagle Eye for you, no setup.
**Full Service, from $500/mo:** we search contracts and jobs with Eagle Eye for you; you only take the calls. [utopiamodels.ai/eagle](https://utopiamodels.ai/eagle)
