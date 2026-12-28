#!/usr/bin/env bash
# Vendors OpenCode's homepage, as their production build renders it, into site/vendor/opencode/ (fleet#19270, Task 1).
# Later tasks turn that page into Eagle Eye's homepage; this script only copies and rewrites asset URLs.
#
#   bash site/build/vendor.sh                     # clone, build, serve, save / (about 8 minutes)
#   OC_DIR=/path/to/built/opencode bash site/build/vendor.sh   # reuse a checkout already built at the pin
#
# Steps: clone github.com/anomalyco/opencode at the pinned commit, `bun install`, `bun script/build.ts --mode production`
# in services/site (needs node >= 24 for vite; a pinned node 24 is fetched if the box's node is older), serve the build
# with OpenCode's own perf/serve.ts (workerd via Miniflare, every outbound fetch answered offline), save `/`, then copy
# the files the page references into site/vendor/opencode/ with their URLs rewritten to /vendor/opencode/...
# Heavy media (media-manifest.txt videos) is not fetched: their <source src> become data-omitted-src.
set -euo pipefail

COMMIT=a8fe768419b218adf18861efc1f11dd5c4de6dad
REPO=https://github.com/anomalyco/opencode
NODE24=v24.24.0
NODE24_SHA=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
PORT=${PORT:-4391}

here=$(cd "$(dirname "$0")" && pwd)
site=$(cd "$here/.." && pwd)
out="$site/vendor/opencode"
work=$(mktemp -d)
trap 'kill "${serve_pid:-}" 2>/dev/null || true; rm -rf "$work"' EXIT

# node >= 24 for vite's config loader (OpenCode's engines field says >=24).
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  tarball="node-$NODE24-linux-x64.tar.xz"
  curl -fsSL "https://nodejs.org/dist/$NODE24/$tarball" -o "$work/$tarball"
  echo "$NODE24_SHA  $work/$tarball" | sha256sum -c --quiet
  tar xf "$work/$tarball" -C "$work"
  export PATH="$work/node-$NODE24-linux-x64/bin:$PATH"
fi

if [ -z "${OC_DIR:-}" ]; then
  OC_DIR="$work/opencode"
  git clone -q --filter=blob:none --no-checkout "$REPO" "$OC_DIR"
  git -C "$OC_DIR" checkout -q "$COMMIT"
  (cd "$OC_DIR" && bun install)
  (cd "$OC_DIR/services/site" && bun script/build.ts --mode production)
fi
[ "$(git -C "$OC_DIR" rev-parse HEAD)" = "$COMMIT" ] || { echo "vendor: $OC_DIR is not at $COMMIT" >&2; exit 1; }
oc_site="$OC_DIR/services/site"
[ -d "$oc_site/.cloudflare/output" ] || { echo "vendor: no production build in $oc_site/.cloudflare/output" >&2; exit 1; }

# Serve the production build locally and save / from it.
(cd "$oc_site" && exec bun perf/serve.ts --port "$PORT") > "$work/serve.log" 2>&1 &
serve_pid=$!
for _ in $(seq 60); do curl -fs -o "$work/index.html" "http://127.0.0.1:$PORT/" && break; sleep 1; done
[ -s "$work/index.html" ] || { cat "$work/serve.log" >&2; echo "vendor: perf/serve.ts never answered /" >&2; exit 1; }

rm -rf "$out"
mkdir -p "$out"
cat > "$work/vendor.mjs" <<'NODE'
// Copies what the saved page references from the build's public dir, rewriting root URLs to /vendor/opencode/...
import fs from 'node:fs'; import path from 'node:path';
const [page, pub, out] = process.argv.slice(2);
const P = '/vendor/opencode';
const exists = (rel) => { try { return fs.statSync(path.join(pub, rel)).isFile(); } catch { return false; } };
// Fonts go to fonts/; everything else keeps its path under vendor/opencode/.
const dest = (rel) => (/\.woff2?$/.test(rel) ? `fonts/${path.basename(rel)}` : rel);
const copied = new Map();
const copy = (rel) => {
  if (!copied.has(rel)) {
    copied.set(rel, dest(rel));
    fs.mkdirSync(path.dirname(path.join(out, dest(rel))), { recursive: true });
    fs.copyFileSync(path.join(pub, rel), path.join(out, dest(rel)));
  }
  return `${P}/${copied.get(rel)}`;
};
const ROOT = /(?<=["'`(\s,=])\/(?![/\s])[A-Za-z0-9_][^"'`\s(),<>]*/g;
// A root path the build ships as a file becomes a vendored file; others are left for the caller to judge.
const rewriteAssets = (text, keep = () => true) => text.replace(ROOT, (u) => {
  const rel = u.replace(/[?#].*$/, '').slice(1);
  return exists(rel) && !rel.endsWith('.html') && keep(rel) ? copy(rel) + u.slice(rel.length + 1) : u;
});

// 1. The page.
let html = fs.readFileSync(page, 'utf8');
const omitted = [];
html = html.replace(/<source\b([^>]*?)\ssrc="(\/[^"]+\.mp4)"/g, (_, a, u) => { omitted.push(u); return `<source${a} data-omitted-src="${u}"`; });
// Only where the browser loads from: attribute values (src, srcset, style, data-*) and <style> blocks, not page text.
html = html.replace(/(=")([^"]*)"/g, (_, a, v) => `${a}${rewriteAssets(' ' + v).slice(1)}"`);
html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g, (_, a, css, b) => a + rewriteAssets(css) + b);
// Page links the build does not ship as files stay OpenCode's pages, absolute, until Task 2 replaces them.
const linked = new Set();
html = html.replace(/(\shref=")(\/(?!\/|vendor\/opencode\/)[^"]+)"/g, (_, a, u) => { linked.add(u); return `${a}https://opencode.ai${u}"`; });

// 2. The scripts and stylesheets it loads, and every chunk they import (static, dynamic, Vite's preload map).
// From code, only chunks, fonts and files in folders the page itself uses: chunks for other pages (legal, press,
// arcade) name their own art, which the homepage never shows.
const pageDirs = new Set([...copied.keys()].filter((r) => r.includes('/')).map((r) => r.split('/')[0]));
const keep = (rel) => /\.(js|css|woff2?)$/.test(rel) || pageDirs.has(rel.split('/')[0]);
const queue = [...copied.keys()].filter((r) => /\.(js|css)$/.test(r));
const seen = new Set();
while (queue.length) {
  const rel = queue.shift();
  if (seen.has(rel)) continue;
  seen.add(rel);
  let text = fs.readFileSync(path.join(pub, rel), 'utf8');
  const dir = path.posix.dirname(rel);
  for (const m of text.matchAll(/["'`](\.\.?\/[^"'`]+\.(?:js|css))["'`]/g)) {
    const dep = path.posix.join(dir, m[1]);
    if (exists(dep)) { copy(dep); queue.push(dep); }
  }
  for (const m of text.matchAll(/["'`](_build\/assets\/[^"'`]+)["'`]/g)) if (exists(m[1])) { copy(m[1]); queue.push(m[1]); }
  // Vite's preload helper prefixes "/" to the map's "_build/assets/..." entries.
  text = text.replace(/(["'`])_build\/assets\//g, `$1${P.slice(1)}/_build/assets/`);
  text = rewriteAssets(text, keep);
  // Paths built at run time (`/logos/companies/${name}.svg`): vendor that folder's images, rewrite the prefix.
  text = text.replace(/`\/((?:[A-Za-z0-9_-]+\/)+)(?=\$\{)/g, (m, d) => {
    const abs = path.join(pub, d);
    if (!pageDirs.has(d.split('/')[0]) || !fs.existsSync(abs)) return m;
    for (const f of fs.readdirSync(abs)) if (/\.(svg|png|jpe?g|webp|avif)$/.test(f)) copy(d + f);
    return `\`${P}/${d}`;
  });
  fs.writeFileSync(path.join(out, copied.get(rel)), text);
}

fs.writeFileSync(path.join(out, 'index.html'), html);
const report = { files: copied.size, omittedVideos: [...new Set(omitted)].length, opencodeLinks: [...linked].sort() };
console.log(JSON.stringify(report, null, 1));
NODE
node "$work/vendor.mjs" "$work/index.html" "$oc_site/.output/public" "$out"

# Logos later tasks place (byos providers, tools); meta has no logos/providers file at the pin, so /providers/meta.svg.
mkdir -p "$out/logos/providers" "$out/logos/tools"
for p in anthropic openai google xai deepseek mistral moonshotai; do cp "$oc_site/public/logos/providers/$p.svg" "$out/logos/providers/"; done
cp "$oc_site/public/providers/meta.svg" "$out/logos/providers/meta.svg"
cp "$oc_site"/public/logos/tools/*.svg "$out/logos/tools/"

# R6 (Task 2): no contributor faces on our site, and no OpenCode analytics funnel (it would 404 here).
# OpenCode's own name and pictures are not served either: its manifest, icons and card stills (no page uses them).
rm -rf "$out/avatars" "$out/media" "$out/site.webmanifest" "$out"/favicon-v3.ico "$out"/favicon-96x96-v3.png "$out"/apple-touch-icon-v3.png
grep -q 'e(`/console/funnel/v1.js`)' "$out"/_build/assets/entry-*.js || { echo "vendor: funnel import not found in the entry bundle" >&2; exit 1; }
sed -i 's#e(`/console/funnel/v1.js`)#Promise.reject()#' "$out"/_build/assets/entry-*.js
# R6: OpenCode's search palette, logo brand menu, console hint, Markdown view and orb (each guarded).
node "$(dirname "$0")/vendor-cuts.mjs" "$out"/_build/assets/entry-*.js
# The footer's letters: site/build/home.mjs puts our shapes into the wordmark data module (site/build/face.mjs).

cp "$OC_DIR/LICENSE" "$out/LICENSE"
cp "$OC_DIR/LICENSE" "$out/LICENSE.txt"   # the same notice with an extension, linked from /terms (R8)
cp "$oc_site/src/asset/fonts/OpenMono-OFL.txt" "$out/OFL.txt"
cat > "$out/SOURCE" <<EOF
OpenCode homepage (/), vendored as built.
repo:    $REPO
commit:  $COMMIT
build:   bun install && cd services/site && bun script/build.ts --mode production   (node $(node -v), bun $(bun --version))
saved:   / from the production build served locally by services/site/perf/serve.ts (workerd; outbound fetches answered offline).
         The build needed no Cloudflare secrets; serving it locally is how OpenCode renders a static page outside Cloudflare.
script:  site/build/vendor.sh
date:    $(date -u +%Y-%m-%d)
licence: LICENSE (OpenCode, MIT), OFL.txt (OpenMono, SIL OFL 1.1)
not vendored: media-manifest.txt videos (<source data-omitted-src>), outside images (GitHub avatars).
EOF
echo "vendor: wrote $(find "$out" -type f | wc -l) files, $(du -sh "$out" | cut -f1), to $out"
