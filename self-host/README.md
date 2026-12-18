# Eagle Eye, self-hosted

Run the whole Eagle Eye (Postgres 18, the server and the UI) on your own machine with Docker. Apache-2.0, free.

One command (needs Docker with Compose v2; asks for your email, writes `.env`, starts it):

```bash
curl -fsSL https://raw.githubusercontent.com/utopia-models/eagle-eye/main/self-host/install.sh | sh
```

Or by hand:

```bash
git clone https://github.com/utopia-models/eagle-eye
cd eagle-eye/self-host
./init.sh you@example.com     # makes .env from .env.example and generates the secrets
docker compose up -d          # first start: about a minute (builds the image, migrates the database)
```

Open **http://localhost:8798**, enter the email you gave `init.sh`, and press *Email me a sign-in link*. With no mail
server set up the link is printed to the server log instead:

```bash
docker compose logs eagle | grep magic
```

Open that link and you are signed in to your workspace, with one sample lead in **Hunts** (delete it any time, or set
`EAGLE_SAMPLE_LEAD=0` before the first start).

Needs Docker with Compose v2. Nothing else: no Node, no Postgres on the host.

## What runs

| Service | What it is |
|---|---|
| `db` | `postgres:18`, data in the `db` volume |
| `eagle` | eagle-server (REST + SSE API, worker) serving the UI from `eagle/ui/static` on port 8798; files in the `data` volume |

On every start the `eagle` container, idempotently:

1. creates the database roles (`eagleeye_owner`, the login that owns every object; `eagle_app`, which serves requests under row-level security) and the `eagleeye` database;
2. runs the migrations;
3. makes one workspace (`EAGLE_OWNER_WORKSPACE`, default `me`) with `OWNER_EMAIL` as its owner;
4. adds one sample lead if the workspace has none;
5. starts the server.

Only emails that are members of a workspace can get a sign-in link or an account.

## Settings

Everything is in `.env`; [`.env.example`](.env.example) lists every variable the server reads, with what it does.
The ones you are likely to change:

| Variable | What |
|---|---|
| `OWNER_EMAIL`, `OWNER_NAME`, `EAGLE_WORKSPACE_NAME` | who signs in and what the workspace is called |
| `EAGLE_PUBLIC_URL` | the URL people open (behind your own domain: `https://crm.example.com`); sign-in links use it |
| `EAGLE_PUBLISH` | where the port is published; `127.0.0.1:8798` (default) keeps it on this machine |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | mail the sign-in links instead of logging them |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in plus read-only Contacts and Gmail |
| `EAGLE_KIT_DIR` | a clone of your [resource-kit](https://github.com/utopia-models/resource-kit) fork (see its `FORK.md`), mounted read-only |

`init.sh` generates `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD` and `EAGLE_DB_PASSWORD` and never replaces one that is
set. Keep `.env` private (it is git-ignored and `init.sh` makes it mode 600).

After changing `.env`: `docker compose up -d` again.

## Your agents

Mint a write key for an agent and post leads to the REST API (see [`eagle/server/TENANT-API.md`](../eagle/server/TENANT-API.md)):

```bash
docker compose exec eagle npm run -s key -- mint my-agent --workspace me --scopes huntItems:write,people:write
```

## Update, back up, remove

```bash
git pull && docker compose up -d --build                         # update; migrations run on start
docker compose exec db pg_dump -U postgres eagleeye > backup.sql  # back up
docker compose down          # stop (data stays in the volumes);  docker compose down -v  also deletes the data
```

## Have us run it

Most people would rather not run servers. **$23/mo:** we host Eagle Eye for you, no setup.
**Full Service, from $500/mo:** we search contracts and jobs with Eagle Eye for you; you only take the calls. [utopiamodels.ai/eagle](https://utopiamodels.ai/eagle)

The same module shape for the other products: [Eagle Live `self-host/`](https://github.com/utopia-models/eagle-live/tree/main/self-host)
(Agent Eagle ships inside it) and the [resource kit](https://github.com/utopia-models/resource-kit/blob/main/FORK.md).
All three are listed at [eagleeye.sh/self-host](https://eagleeye.sh/self-host).
