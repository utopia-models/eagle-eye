#!/bin/sh
# Writes .env from .env.example with fresh random secrets and your email, then prints the password you sign in with.
# Usage: ./init.sh you@example.com      (--force replaces .env; the database keeps its old password, so also run "docker compose down -v" to start over)
set -eu
cd "$(dirname "$0")"
email="${1:-}"; force="${2:-}"
[ "$email" = "--force" ] && { email="${2:-}"; force="--force"; }
if [ -f .env ] && [ "$force" != "--force" ]; then echo ".env exists already (./init.sh you@example.com --force replaces it)"; exit 0; fi
if [ -z "$email" ]; then printf "Your email (you sign in with it): "; read -r email; fi
case "$email" in *@*.*) ;; *) echo "that is not an email address: $email" >&2; exit 1 ;; esac
rnd() { if command -v openssl >/dev/null 2>&1; then openssl rand -hex "$1"; else head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; fi; }
pw="$(rnd 12)"
sed -e "s|^OWNER_EMAIL=.*|OWNER_EMAIL=$email|" \
    -e "s|^OWNER_PASSWORD=.*|OWNER_PASSWORD=$pw|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rnd 24)|" \
    -e "s|^EAGLE_DB_PASSWORD=.*|EAGLE_DB_PASSWORD=$(rnd 24)|" \
    -e "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$(rnd 32)|" \
    -e "s|^EAGLE_SECRETS_KEY=.*|EAGLE_SECRETS_KEY=$(rnd 32)|" \
    .env.example > .env
chmod 600 .env
if grep -q "change-me" .env; then echo "init.sh failed to fill every secret" >&2; exit 1; fi
cat <<MSG
Wrote .env (secrets generated; keep this file private).

  Sign in at:  http://localhost:8798
  Email:       $email
  Password:    $pw

Next:  docker compose up -d     (first build takes a few minutes)
The password lives in .env as OWNER_PASSWORD; change it there and run docker compose up -d again.
MSG
