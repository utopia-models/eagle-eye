// OpenCode's homepage, vendored as built (fleet#19270, Task 1). Later tasks turn it into Eagle Eye's homepage,
// so the HTML keeps OpenCode's data-section / data-component / data-slot hooks and loads nothing from opencode.ai.
// Run from the repo root:  node --test site/test/vendor.test.mjs   (regenerate with: bash site/build/vendor.sh)
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url'; import test from 'node:test';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(site, 'vendor', 'opencode');
const read = (f) => fs.readFileSync(path.join(vendor, f), 'utf8');
const html = () => read('index.html');

test('SOURCE pins the OpenCode commit it was built from', () => {
  assert.match(read('SOURCE'), /a8fe768419b218adf18861efc1f11dd5c4de6dad/);
});

test('OpenCode MIT notice and OpenMono OFL ship beside it', () => {
  assert.match(read('LICENSE'), /MIT License/);
  assert.match(read('OFL.txt'), /SIL OPEN FONT LICENSE/i);
});

test('the R2 sections are present, in OpenCode\'s order', () => {
  // DOM order as rendered. OpenCode's inline #home-order style puts the cards (order 1) above the logo strip (order 2).
  const want = ['hero', 'logos', 'products', 'what', 'getStarted', 'byos', 'tools', 'openSource', 'console'];
  const body = html().slice(html().indexOf('<main'));
  const got = [...body.matchAll(/<section\b[^>]*\bdata-section="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(got.filter((s) => want.includes(s)), want);
  const h = html();
  const at = (re) => { const i = h.search(re); assert.ok(i >= 0, `missing ${re}`); return i; };
  assert.ok(at(/data-component="topbar"/) < at(/data-section="hero"/), 'menu before headline');
  assert.ok(at(/data-section="console"/) < at(/data-component="site-footer"/), 'dark box before footer');
});

test('the hooks later tasks use are intact', () => {
  const h = html();
  for (const s of ['openSource', 'byos', 'tools', 'getStarted']) assert.match(h, new RegExp(`data-section="${s}"`));
  for (const c of ['product-card', 'logo-wall', 'site-footer']) assert.match(h, new RegExp(`data-component="${c}"`));
  for (const name of ['wordmark', 'site-split', 'site-menu']) assert.match(h, new RegExp(`data-(component|slot)="${name}"`));
});

test('every src/href starting with / resolves to a file under site/', () => {
  const missing = [];
  // Contributor faces, OpenCode's icons, manifest and card stills are deleted (R6, Task 2); the source page keeps its <img> tags and is not served.
  for (const m of html().matchAll(/\s(?:src|href)="(\/(?!\/|vendor\/opencode\/(?:avatars\/|media\/|site\.webmanifest|favicon-|apple-touch-icon-))[^"#?]*)/g)) {
    let p = path.join(site, decodeURIComponent(m[1]));
    if (m[1].endsWith('/')) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) missing.push(m[1]);
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('nothing on the page loads from opencode.ai', () => {
  // Links (<a href>) may still point there until Task 2; loaded resources may not.
  const loads = [...html().matchAll(/<(?:script|img|source|video|link(?![^>]*rel="(?:canonical|alternate|describedby)"))\b[^>]*\s(?:src|href)="https?:\/\/(?:[\w-]+\.)?opencode\.ai[^"]*"/g)].map((m) => m[0]);
  assert.deepEqual(loads, []);
});

test('exactly one module script, and its file is vendored', () => {
  const mods = [...html().matchAll(/<script\b[^>]*type="module"[^>]*>/g)].map((m) => m[0]);
  assert.equal(mods.length, 1);
  const src = mods[0].match(/src="([^"]+)"/)[1];
  assert.match(src, /^\/vendor\/opencode\/_build\//);
  assert.ok(fs.existsSync(path.join(site, src)));
});
