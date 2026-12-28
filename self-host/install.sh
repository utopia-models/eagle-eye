#!/bin/sh
# Eagle Eye, one command: checks Docker, downloads the repo, makes .env (asks for your email), starts it, prints your sign-in.
#   curl -fsSL eagleeye.sh/install | sh      (eagleeye.sh/install serves this file from main)
# No account, no secret store, no Google sign-in needed: you sign in with your email and a password this prints.
#   EAGLE_EYE_DIR=path      where to install       (default: ./eagle-eye)
#   EAGLE_EYE_REF=main      branch or tag
#   OWNER_EMAIL=you@x.com   skip the question (needed when there is no terminal): curl -fsSL eagleeye.sh/install | OWNER_EMAIL=you@x.com sh
#   EAGLE_EYE_NO_START=1    set up .env only
#   EAGLE_EYE_ENV=path      use this .env (an older install's self-host/.env) instead of writing a new one: how you update
#   Update (a new backup name each time, so the newest .env is the one reused):
#     b=eagle-eye.old-$(date +%Y%m%d-%H%M%S) && mv eagle-eye "$b" && curl -fsSL eagleeye.sh/install | EAGLE_EYE_ENV="$b/self-host/.env" sh
# Licensed under the Apache License 2.0. Source: https://github.com/utopia-models/eagle-eye
set -eu

bad_email() { die "enter one email address, like you@example.com"; }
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
    say "Using the existing ${dir} as it is (not updated; your .env is kept)."
    say "To update (run from this folder's parent): b=${dir}.old-\$(date +%Y%m%d-%H%M%S) && mv ${dir} \"\$b\" && curl -fsSL eagleeye.sh/install | ${EAGLE_EYE_DIR:+EAGLE_EYE_DIR=${dir} }EAGLE_EYE_ENV=\"\$b/self-host/.env\" sh"
  fi

  if [ -n "${EAGLE_EYE_ENV:-}" ] && [ ! -f "$dir/self-host/.env" ]; then
    [ -f "$EAGLE_EYE_ENV" ] || die "EAGLE_EYE_ENV=$EAGLE_EYE_ENV is not a file"
    cp "$EAGLE_EYE_ENV" "$dir/self-host/.env" && chmod 600 "$dir/self-host/.env"
    say "Using the .env from ${EAGLE_EYE_ENV} (same sign-in, same database password)"
  fi
  cd "$dir/self-host"
  # One Eagle Eye per Docker: the compose project is always "eagle-eye", so its database volume outlives any folder. A new .env
  # would hold a new database password the old volume does not know (the server would never come up), and a second folder would
  # take over the first one's containers.
  if [ ! -f .env ] && docker volume inspect eagle-eye_eagle-db >/dev/null 2>&1; then
    die "an Eagle Eye database already exists in this Docker (volume eagle-eye_eagle-db), made by another install.
  Keep it: run this again with EAGLE_EYE_DIR set to that install's folder, or EAGLE_EYE_ENV=<that folder>/self-host/.env
  Delete it and all its data: docker compose -p eagle-eye down -v   (then run this again)"
  fi
  email="${OWNER_EMAIL:-}"
  if [ -z "$email" ] && ! grep -q '^OWNER_EMAIL=.' .env 2>/dev/null; then
    if { : </dev/tty; } 2>/dev/null; then
      printf "Your email (it signs in to Eagle Eye): " >/dev/tty; read -r email </dev/tty
    else
      die "no terminal to ask your email; run again with OWNER_EMAIL=you@example.com"
    fi
  fi
  if [ -z "$email" ]; then grep -q "^OWNER_EMAIL=." .env 2>/dev/null || bad_email
  else
    # one plain address: no spaces, one @, a dot in the domain, none of the characters a shell or init.sh's sed would act on
    case "$email" in *[[:space:]]*|*@*@*|*[\|\&\\\$\`\;\<\>\"\'\(\)\*\?\[]*|*.) bad_email ;; ?*@?*.?*) ;; *) bad_email ;; esac
  fi
  ./init.sh "$email"
  [ -n "${EAGLE_EYE_NO_START:-}" ] && { say "Ready. Start it: cd ${dir}/self-host && docker compose up -d"; exit 0; }

  port="$(grep '^EAGLE_PORT=' .env | cut -d= -f2-)"; port="${port:-8798}"
  move_port="pick another port: cd $(pwd), set EAGLE_PORT=9000 and EAGLE_URL=http://localhost:9000 in .env (keeps your data and sign-in), then: docker compose up -d --build"
  # the port must be free before the first start, unless it is this install's own server already listening there
  if [ -z "$(docker compose ps -q eagle 2>/dev/null)" ] && command -v curl >/dev/null 2>&1; then
    rc=0; curl -s --noproxy '*' -o /dev/null --max-time 3 "http://127.0.0.1:${port}/" || rc=$?
    [ "$rc" -eq 7 ] || die "port ${port} is taken by another program on this machine; ${move_port}"
  fi
  say "Starting (first start builds the image: about a minute)"
  docker compose up -d --build
  tries=0
  until [ "$(docker compose ps --format '{{.Health}}' eagle 2>/dev/null)" = "healthy" ]; do
    case "$(docker compose ps --format '{{.State}} {{.Health}}' eagle 2>/dev/null)" in *unhealthy*|exited*|dead*) docker compose logs --tail 40 eagle; die "the server failed to start; logs above (port ${port} taken? ${move_port})";; esac
    tries=$((tries + 1)); [ "$tries" -lt 120 ] || { docker compose logs --tail 40 eagle; die "did not become healthy in 10 min; logs above"; }
    sleep 5
  done
  url="$(grep '^EAGLE_URL=' .env | cut -d= -f2-)"; url="${url:-http://localhost:${port}}"
  say "Eagle Eye is running on ${url}"
  say "Sign in with   email: $(grep '^OWNER_EMAIL=' .env | cut -d= -f2-)   password: $(grep '^OWNER_PASSWORD=' .env | cut -d= -f2-)"
  say "(both are in $(pwd)/.env; keep that file private). Stop: docker compose down (your data stays in a Docker volume)."
}

main "$@"
