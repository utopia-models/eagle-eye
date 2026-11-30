#!/bin/bash
# install.sh — set up what the Eagle Eye feed on Ra needs besides its code (knowledge#19365). Run from any box that reaches Ra:
#   bash packages/core/install.sh
# Code and unit are deployed on merge: the deploy automation keeps /srv/eagle-eye-app at this repo's main, installs
# eagle-eye-feed.service and restarts it when packages/core changes. This script only keeps the per-deployment config
# (private overlay clone at /srv/eagle-eye/config, utopia-models/eagle-eye-utopia) and the data directory
# (/srv/eagle-eye/data). Re-running updates the config to origin/main and restarts the unit.
set -euo pipefail
ssh -o BatchMode=yes pharaoh@ra '
  set -e
  sudo install -d -o eagle -g eagle -m 0755 /srv/eagle-eye /srv/eagle-eye/data /srv/eagle-eye/media
  as_eagle() { sudo -u eagle -H env XDG_RUNTIME_DIR=/run/user/$(id -u eagle) "$@"; }
  clone() { # clone <url> <dir>: clone once, then fast-forward to origin/main
    if [ -d "$2/.git" ]; then as_eagle git -C "$2" fetch -q origin && as_eagle git -C "$2" merge -q --ff-only origin/main
    else as_eagle git clone -q "$1" "$2"; fi; }
  clone https://github.com/utopia-models/eagle-eye-utopia /srv/eagle-eye/config
  as_eagle systemctl --user restart eagle-eye-feed.service
  as_eagle systemctl --user --no-pager status eagle-eye-feed.service | head -5'
