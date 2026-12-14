#!/bin/sh
# Eagle Eye self-host setup: makes .env from .env.example, generates the secrets, and records who signs in.
#   ./init.sh you@example.com        then: docker compose up -d   and open http://localhost:8798
# Re-running keeps an existing .env and never replaces a value that is already set.
set -eu
cd "$(dirname "$0")"

rand() { openssl rand -hex 32 2>/dev/null || od -An -tx1 -N32 /dev/urandom | tr -d ' \n'; }
# set KEY=VALUE in .env only when KEY is empty there
fill() {
  if grep -q "^$1=$" .env; then
    tmp=$(mktemp) && sed "s|^$1=$|$1=$2|" .env > "$tmp" && cat "$tmp" > .env && rm -f "$tmp"
    echo "  $1 set"
  fi
}

if [ ! -f .env ]; then
  (umask 077 && cp .env.example .env)
  echo "made .env from .env.example"
fi
chmod 600 .env

fill BETTER_AUTH_SECRET "$(rand)"
fill POSTGRES_PASSWORD "$(rand)"
fill EAGLE_DB_PASSWORD "$(rand)"

email="${1:-}"
if [ -z "$email" ] && grep -q '^OWNER_EMAIL=$' .env && [ -t 0 ]; then
  printf "Your email (it signs in to Eagle Eye): "; read -r email
fi
if [ -n "$email" ]; then
  case "$email" in *@*.*) ;; *) echo "not an email: $email" >&2; exit 2 ;; esac
  case "$email" in *'|'*|*' '*) echo "not an email: $email" >&2; exit 2 ;; esac
  tmp=$(mktemp) && sed "s|^OWNER_EMAIL=.*|OWNER_EMAIL=$email|" .env > "$tmp" && cat "$tmp" > .env && rm -f "$tmp"
  echo "  OWNER_EMAIL=$email"
fi
grep -q '^OWNER_EMAIL=.' .env || { echo "set OWNER_EMAIL in .env (or run ./init.sh you@example.com)" >&2; exit 2; }

mkdir -p kit
echo
echo "Ready. Start it:   docker compose up -d"
echo "Then open http://localhost:8798, enter your email, and (with no SMTP set) take the sign-in link from:"
echo "                   docker compose logs eagle | grep magic"
