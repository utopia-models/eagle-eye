#!/bin/sh
# Eagle Eye, one command: checks Docker, downloads the repo, makes .env (asks for your email), starts it, prints your sign-in.
#   curl -fsSL eagleeye.sh/install | sh      (eagleeye.sh/install serves this file from main)
# No account, no secret store, no Google sign-in needed: you sign in with your email and a password this prints.
#   EAGLE_EYE_DIR=path      where to install       (default: ./eagle-eye)
#   EAGLE_EYE_REF=main      branch or tag
#   OWNER_EMAIL=you@x.com   skip the question (needed when there is no terminal): curl -fsSL eagleeye.sh/install | OWNER_EMAIL=you@x.com sh
#   EAGLE_EYE_NO_START=1    set up .env only
# Licensed under the Apache License 2.0. Source: https://github.com/utopia-models/eagle-eye
set -eu

say() { printf '\033[38;2;217;179;91m▲\033[0m %s\n' "$*"; }
die() { printf 'eagle-eye: %s\n' "$*" >&2; exit 1; }

# all of it in main, called on the last line: piped through sh, nothing runs until the whole file has arrived, and no command
# below can read the rest of the script from stdin (rustup's and Docker's get.docker.com pattern)
main() {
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
    mkdir -p "$tmp/src"
    tar -xzf "$tmp/s.tgz" -C "$tmp/src" --strip-components=1 || die "could not unpack the download"
    mkdir -p "$dir"
    cp -R "$tmp/src/." "$dir/"
  else
    say "Using the existing ${dir} as it is (not updated; your .env is kept). To update: cd ${dir} && git pull, or remove it and run this again"
  fi

  cd "$dir/self-host"
  email="${OWNER_EMAIL:-}"
  if [ -z "$email" ] && ! grep -q '^OWNER_EMAIL=.' .env 2>/dev/null; then
    if { : </dev/tty; } 2>/dev/null; then
      printf "Your email (it signs in to Eagle Eye): " >/dev/tty; read -r email </dev/tty
    else
      die "no terminal to ask your email; run again with OWNER_EMAIL=you@example.com"
    fi
  fi
  if [ -z "$email" ]; then grep -q "^OWNER_EMAIL=." .env 2>/dev/null || die "enter one email address, like you@example.com"
  else case "$email" in *" "*|*@*@*|@*|*@|*[!@]) case "$email" in *[!@]*@*.*[!.]) [ "${email#* }" = "$email" ] || die "enter one email address, like you@example.com";; *) die "enter one email address, like you@example.com";; esac;; *) die "enter one email address, like you@example.com";; esac; fi
  ./init.sh "$email"
  [ -n "${EAGLE_EYE_NO_START:-}" ] && { say "Ready. Start it: cd ${dir}/self-host && docker compose up -d"; exit 0; }

  say "Starting (first start builds the image: about a minute)"
  docker compose up -d --build
  tries=0
  until [ "$(docker compose ps --format '{{.Health}}' eagle 2>/dev/null)" = "healthy" ]; do
    case "$(docker compose ps --format '{{.State}} {{.Health}}' eagle 2>/dev/null)" in *unhealthy*|exited*|dead*) docker compose logs --tail 40 eagle; die "the server failed to start; logs above (port ${EAGLE_PORT:-8798} taken? run: EAGLE_PORT=9000 ./init.sh you@example.com --force)";; esac
    tries=$((tries + 1)); [ "$tries" -lt 120 ] || { docker compose logs --tail 40 eagle; die "did not become healthy in 10 min; logs above"; }
    sleep 5
  done
  port="$(grep '^EAGLE_PORT=' .env | cut -d= -f2-)"; url="$(grep '^EAGLE_URL=' .env | cut -d= -f2-)"; url="${url:-http://localhost:${port:-8798}}"
  say "Eagle Eye is running on ${url}"
  say "Sign in with   email: $(grep '^OWNER_EMAIL=' .env | cut -d= -f2-)   password: $(grep '^OWNER_PASSWORD=' .env | cut -d= -f2-)"
  say "(both are in $(pwd)/.env; keep that file private). Stop: docker compose down (your data stays in a Docker volume)."
}

main "$@"
