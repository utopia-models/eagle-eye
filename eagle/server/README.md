# Eagle Eye server

REST + SSE API and worker behind the Eagle Eye UI (Postgres, Hono, TypeScript). Apache-2.0.

Nothing about a person lives in this code. A workspace (tenant), its members and its hunt types are **config**, written into the database by
`npm run seed` from a directory of JSON files you keep private; a tenant's roles, filters and outreach copy are `tenants/<slug>.json`.
Only the blank templates ship: `tenants/_template.json` and `seed/_template.json`.

## Run it with Docker (recommended)

`self-host/` (repo root): `./init.sh you@example.com && docker compose up -d`, then sign in at http://localhost:8798 with the printed password.
Postgres 18, the roles, the migrations and the owner account are all done for you; see [`../self-host/README.md`](../../self-host/README.md).

Self-host settings the server reads: `EAGLE_LOCAL_SIGNIN=1` (email + password for `OWNER_EMAIL` / `OWNER_PASSWORD`, sign-up closed),
`EAGLE_NO_VAULT=1` (environment only; also the default on any machine without the fleet's vault script), `EAGLE_MAIL_LOG=1` (print mail to the log
when no sender is set), `BETTER_AUTH_SECRET`, `EAGLE_SECRETS_KEY`, `BETTER_AUTH_URL`, `EAGLE_PUBLIC_HOSTS`.

## Run it from a fresh clone (without Docker)

Needs Node 24+ and PostgreSQL 18 (native `uuidv7()`; `pg_trgm` ships with it), with a role that may create roles and databases.

```bash
git clone https://github.com/utopia-models/eagle-eye && cd eagle-eye/eagle/server
npm ci

# 1. database + the two roles the migrations expect (the owner role runs migrations; eagle_app serves requests under row-level security)
createdb eagleeye
psql eagleeye -c "create role eagleeye_owner superuser login" -c "create role eagle_app nologin"   # "superuser" for a local trial only

# 2. your workspace: copy the template, set slug / name / your email; keep the copy OUT of git
mkdir -p ~/eagle-config && cp seed/_template.json ~/eagle-config/me.json   # then edit it: "slug": "me", your name and email

# 3. migrate + seed, then start the server and the UI on one port
npm run migrate
npm run seed -- ~/eagle-config
EAGLE_OWNER_WORKSPACE=me EAGLE_OPEN_READ=me EAGLE_UI_DIR=../ui/static npm start
# open http://127.0.0.1:8798/
```

`EAGLE_OPEN_READ` lists workspaces readable without a token (local trial only). For writes, mint a key:
`npm run key -- mint my-agent --workspace me --scopes leads:write,people:write,accounts:write,replies:write`. See `TENANT-API.md` for the write API.

## Settings

| env | default | what |
|---|---|---|
| `PG_DATABASE_URL`, or `PGHOST` / `PG_DATABASE` / `PG_USER` | unix socket, db `eagleeye` | database |
| `EAGLE_HOST`, `EAGLE_PORT` | `127.0.0.1`, `8798` | bind address |
| `EAGLE_OWNER_WORKSPACE` | the `tenants/<slug>.json` with `"owner": true`, else `owner` | the deployment's own workspace (everything else is a tenant) |
| `EAGLE_TENANTS_DIR` | `./tenants` | where tenant settings are read |
| `EAGLE_UI_DIR` | unset | serve the UI static files from this folder |
| `EAGLE_DEPLOY_CONFIG` | `./deploy.json` if present | machine-specific settings (sibling-service URLs, data folders); see `src/deploy.ts` |

## Tests

`npm test` runs against a throwaway database `eagleeye_test` (`PG_TEST_DATABASE` to rename) and uses only `test/fixtures/` config.

`check_no_private_data.py` fails on any email, tailnet IP, secret, Drive link, home path or phone number in this tree; the fleet's sync also runs it with
its private config as a deny list before anything is published.

## Workspaces, the demo workspace and the API document

- Every row of Leads, People, Accounts, Deals and Tasks carries a `workspace_id`, and row-level security scopes every request to the workspace of its key (migration 0001). The deployment's own workspace is the owner workspace (`utopia` is accepted as its name); `pipelines` and `pipeline_stages` are shared stage vocabulary, not tenant data.
- `demo` (`workspaces.is_demo`, `src/demo.ts`) is a made-up sales-team workspace written on start. Anyone can read it (`?workspace=demo`, or `?tenant=demo` in the web app) and no session can write it. It never holds an owner row, and the owner workspace never lists a demo row (`test/demo_workspace_s8.test.ts`).
- `GET /api/v2/openapi.json` is the OpenAPI 3.1 document (a plain page at `/api/v2/docs`). `POST /api/v2/leads/import` takes a JSON array or a CSV of Leads from any source into the key's workspace, idempotent by (workspace, source, external_id).
