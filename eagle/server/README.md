# Eagle Eye server

REST + SSE API and worker behind the Eagle Eye UI (Postgres, Hono, TypeScript). Apache-2.0.

Nothing about a person lives in this code. A workspace (tenant), its members and its hunt types are **config**, written into the database by
`npm run seed` from a directory of JSON files you keep private; a tenant's roles, filters and outreach copy are `tenants/<slug>.json`.
Only the blank templates ship: `tenants/_template.json` and `seed/_template.json`.

## Run it from a fresh clone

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
`npm run key -- mint my-agent --workspace me --scopes huntItems:write,people:write`. See `TENANT-API.md` for the write API.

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

## Sign-in (Better Auth, UTO-10228)
`/api/auth/*` is Better Auth (`src/auth.ts`, tables `ba_*` from migration 0045). Only emails in `workspace_members` can create an account. A signed-in person is the Cloudflare Access email header or a Better Auth session cookie (`signedInEmail`), and `/api/me` names them. Env: `BETTER_AUTH_SECRET` (required), `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (read-only Contacts + Gmail scopes, one consent), `EAGLE_AUTH_PASSWORD=1` (tests only). Design and the desktop spec: `docs/ONE-CODEBASE-AND-DESKTOP.md`.
