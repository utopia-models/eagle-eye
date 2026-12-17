#!/bin/sh
# Eagle Eye, one command: checks Docker, downloads the repo, makes .env (asks for your email), starts it, prints your sign-in link.
#   curl -fsSL https://raw.githubusercontent.com/utopia-models/eagle-eye/main/self-host/install.sh | sh
# No account, no secret store, no Google sign-in needed: you sign in with a link for your own email, printed here.
#   EAGLE_EYE_DIR=path      where to install       (default: ./eagle-eye)
#   EAGLE_EYE_REF=main      branch or tag
#   OWNER_EMAIL=you@x.com   skip the question (needed when there is no terminal)
#   EAGLE_EYE_NO_START=1    set up .env only
# Licensed under the Apache License 2.0. Source: https://github.com/utopia-models/eagle-eye
set -eu

say() { printf '\033[38;2;217;179;91m▲\033[0m %s\n' "$*"; }
die() { printf 'eagle-eye: %s\n' "$*" >&2; exit 1; }

repo="utopia-models/eagle-eye"
ref="${EAGLE_EYE_REF:-main}"
dir="${EAGLE_EYE_DIR:-eagle-eye}"

say "Eagle Eye: the open-source networking machine, on your own machine."
command -v docker >/dev/null 2>&1 || die "needs Docker: https://docs.docker.com/get-docker/ (then run this again)"
docker compose version >/dev/null 2>&1 || die "needs Docker Compose v2 (docker compose); update Docker"
docker info >/dev/null 2>&1 || die "Docker is installed but not running (or needs sudo); start Docker and run this again"
command -v tar >/dev/null 2>&1 || die "needs tar"

if [ ! -f "$dir/self-host/docker-compose.yml" ]; then
  [ -e "$dir" ] && [ -n "$(ls -A "$dir" 2>/dev/null)" ] && die "$dir exists and is not Eagle Eye; set EAGLE_EYE_DIR to another folder"
  say "Downloading ${repo}@${ref} into ${dir}"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT INT TERM
  if command -v curl >/dev/null 2>&1; then curl -fsSL "https://codeload.github.com/${repo}/tar.gz/${ref}" -o "$tmp/s.tgz" || die "download failed"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$tmp/s.tgz" "https://codeload.github.com/${repo}/tar.gz/${ref}" || die "download failed"
  else die "needs curl or wget"; fi
  mkdir -p "$dir"
  tar -xzf "$tmp/s.tgz" -C "$dir" --strip-components=1
else
  say "Using the existing ${dir} (your .env is kept)"
fi

cd "$dir/self-host"
email="${OWNER_EMAIL:-}"
if [ -z "$email" ] && ! grep -q '^OWNER_EMAIL=.' .env 2>/dev/null; then
  if [ -r /dev/tty ]; then
    printf "Your email (it signs in to Eagle Eye): " >/dev/tty; read -r email </dev/tty
  else
    die "no terminal to ask your email; run again with OWNER_EMAIL=you@example.com"
  fi
fi
./init.sh $email
[ -n "${EAGLE_EYE_NO_START:-}" ] && { say "Ready. Start it: cd ${dir}/self-host && docker compose up -d"; exit 0; }

say "Starting (first start builds the image: about a minute)"
docker compose up -d --build
tries=0
until [ "$(docker compose ps --format '{{.Health}}' eagle 2>/dev/null)" = "healthy" ]; do
  tries=$((tries + 1)); [ "$tries" -lt 120 ] || { docker compose logs --tail 40 eagle; die "did not become healthy in 10 min; logs above"; }
  sleep 5
done
url="$(grep '^EAGLE_PUBLIC_URL=' .env | cut -d= -f2-)"; url="${url:-http://localhost:8798}"
say "Eagle Eye is running on ${url}"
say "Open it, enter your email and press 'Email me a sign-in link'. With no mail server the link is printed here:"
say "  docker compose -f ${dir}/self-host/docker-compose.yml logs eagle | grep magic"
