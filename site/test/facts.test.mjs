// The numbers the homepage states and the check of each plain claim (fleet#19270, R10/R11). No network, no live host.
//   node --test site/test/facts.test.mjs      KIT_MAP=<resource-kit>/map.yaml to read another clone
import assert from 'node:assert/strict'; import fs from 'node:fs'; import test from 'node:test';

const KIT_MAP = process.env.KIT_MAP || '/home/architect/work/ee-research/resource-kit/map.yaml';
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../build/${f}`, import.meta.url), 'utf8'));
const CLAIMS = ['no-lead-cap', 'free-self-host', 'zero-dollar', 'one-line-install', 'api-card', 'star-button', 'android', 'pro-price',
  'multi-agent', 'connected-inbox', 'agents-own-key', 'follow-ups', 'pause-and-cap', 'stop-on-reply', 'playbooks-markdown', 'adapters', 'no-account-needed'];

// Counted here line by line, on its own: every id in the entries list, minus the ids of entries marked rejected.
function kitCount() {
  const keep = new Set(), drop = new Set(); let inside = false, id = null;
  for (const line of fs.readFileSync(KIT_MAP, 'utf8').split('\n')) {
    if (/^[a-z_]+:/.test(line)) { inside = line.startsWith('entries:'); continue; }
    if (!inside) continue;
    if (line.startsWith('- ')) id = null;
    const m = line.match(/^(?:- |  )(id|status): *['"]?([^'"#\s]+)/);
    if (m?.[1] === 'id') keep.add(id = m[2]);
    if (m?.[1] === 'status' && m[2] === 'rejected') { assert.ok(id, 'status before id in a rejected entry'); drop.add(id); }
  }
  return [...keep].filter((k) => !drop.has(k)).length;
}

test('facts.json: kit matches map.yaml', (t) => {
  if (!fs.existsSync(KIT_MAP)) return t.skip(`no resource kit at ${KIT_MAP}; set KIT_MAP`);
  assert.equal(read('facts.json').kit, kitCount());
});

test('facts.json: kit, commits and date are set', () => {
  const f = read('facts.json');
  assert.ok(Number.isInteger(f.kit) && f.kit > 0);
  assert.ok(Number.isInteger(f.commits) && f.commits > 0);
  assert.ok(!Number.isNaN(Date.parse(f.checkedAt)));
});

test('claims.json: every claim has a verdict and how it was checked', () => {
  const c = read('claims.json');
  assert.deepEqual(Object.keys(c).sort(), [...CLAIMS].sort());
  for (const k of CLAIMS) { assert.equal(typeof c[k].ok, 'boolean', k); assert.ok(typeof c[k].how === 'string' && c[k].how.trim(), k); }
  assert.match(c['pro-price'].how, /\/pricing/);
  assert.equal(c['one-line-install'].ok, true);   // fix 2: /install is self-host/install.sh, proven by one real run with Docker
  assert.match(c['one-line-install'].how, /sign-in\/email with the printed password 200/);
  assert.equal(c.android.ok, false);   // flips when the APK is installed on a clean emulator (R18)
});
