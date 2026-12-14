#!/bin/sh
# Container start: roles + database, migrations, the owner workspace from OWNER_EMAIL and one sample lead (all idempotent),
# then the server (API + UI on :8798). With no SMTP_HOST, sign-in links are printed here: docker compose logs eagle | grep magic
set -eu
cd /app/server
mkdir -p "${EAGLE_TENANTS_DIR:-/data/tenants}"
tries=0
until node_modules/.bin/tsx src/selfhost.ts; do
  tries=$((tries + 1))
  [ "$tries" -ge 10 ] && { echo "[selfhost] giving up after $tries tries" >&2; exit 1; }
  echo "[selfhost] retrying in 3 s ($tries/10)" >&2; sleep 3
done
echo "[selfhost] Eagle Eye is starting on ${BETTER_AUTH_URL:-http://localhost:8798}; sign in as ${OWNER_EMAIL}"
exec node_modules/.bin/tsx src/server.ts
