// node --test site-worker/routes.test.cjs (run from the repo root; node >= 22). fleet#19270 R14: every address that answers on eagleeye.sh
// today still answers the same way after the rebuild. TABLE is the status and Location each path got from main's worker.js on 2026-12-28
// (before the rebuild), captured with this same harness: a stubbed ASSETS binding, a stubbed fetch and a stubbed Waitlist Durable Object.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TABLE = {
  '/': [200, null, 'assets'],
  '/install': [200, null, 'install'],
  '/install.sh': [200, null, 'install'],
  '/install/demo': [200, null, 'install'],
  '/demo': [307, 'https://eagleeye.sh/demo/', null],
  '/demo/': [200, null, 'assets'],
  '/start': [200, null, 'assets'],
  '/live': [200, null, 'assets'],
  '/privacy': [200, null, 'assets'],
  '/terms': [200, null, 'assets'],
  '/pricing': [200, null, 'assets'],
  '/docs': [200, null, 'assets'],
  '/p/abc': [307, 'https://app.eagleeye.sh/p/abc', null],
  '/hunts': [301, 'https://eagleeye.sh/leads', null],
  '/hunts/data.json': [301, 'https://eagleeye.sh/leads/data.json', null],
  '/hunts.js': [301, 'https://eagleeye.sh/leads.js', null],
  '/roosts': [301, 'https://eagleeye.sh/accounts', null],
  '/roosts/data.json': [301, 'https://eagleeye.sh/accounts/data.json', null],
  '/roosts.js': [301, 'https://eagleeye.sh/accounts.js', null],
  '/hunts/': [301, 'https://eagleeye.sh/leads', null],
  '/roosts.html?x=1': [301, 'https://eagleeye.sh/accounts?x=1', null],
  'https://www.eagleeye.sh/pricing': [308, 'https://eagleeye.sh/pricing', null],
};

async function harness() {
  const worker = (await import(pathToFileURL(path.resolve(__dirname, 'worker.js')).href)).default;
  const hits = { assets: 0, install: 0, waitlist: [], urls: [], upstream: 200 };
  globalThis.fetch = async (u) => {
    hits.install++; hits.urls.push(String(u)); assert.match(String(u), /install\.sh$/);
    if (hits.upstream === 'throw') throw new TypeError('fetch failed');
    if (hits.upstream === 'html') return new Response('<!doctype html><h1>Error 1101</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    return new Response(hits.upstream === 200 ? '#!/bin/sh\n' : 'Not Found', { status: hits.upstream, headers: { 'Content-Type': 'text/html' } });
  };
  const env = {
    ASSETS: { fetch: async () => { hits.assets++; return new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } }); } },
    WAITLIST: {
      idFromName: (n) => n,
      get: (id) => ({ fetch: async (u) => { hits.waitlist.push([id, String(u)]); return Response.json({ count: 7 }); } }),
    },
  };
  const run = async (p) => {
    const url = p.startsWith('http') ? p : `https://eagleeye.sh${p}`;
    const before = { assets: hits.assets, install: hits.install };
    const res = await worker.fetch(new Request(url, { redirect: 'manual' }), env, { waitUntil() {} });
    const via = hits.install > before.install ? 'install' : hits.assets > before.assets ? 'assets' : null;
    return [res.status, res.headers.get('Location'), via, res];
  };
  return { run, hits };
}

test('every old address answers as it did on main', async () => {
  const { run } = await harness();
  for (const [p, want] of Object.entries(TABLE)) {
    const [status, location, via] = await run(p);
    assert.deepEqual([status, location, via], want, p);
  }
});

test('every OLD_PATHS key is in the table', async () => {
  const src = require('node:fs').readFileSync(path.resolve(__dirname, 'worker.js'), 'utf8');
  const keys = [...src.match(/const OLD_PATHS = \{([\s\S]*?)\};/)[1].matchAll(/'([^']+)':/g)].map((m) => m[1]);
  assert.ok(keys.length >= 6);
  for (const k of keys) assert.ok(TABLE[k], `OLD_PATHS ${k} is checked`);
});

test('/api/waitlist/count still reaches the Durable Object', async () => {
  const { run, hits } = await harness();
  const [status, , , res] = await run('/api/waitlist/count');
  assert.equal(status, 200);
  assert.equal((await res.json()).count, 7);
  assert.deepEqual(hits.waitlist.at(-1), ['hosted-cloud', 'https://waitlist/count?product=eagle-eye']);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
});

test('every page the table serves from ASSETS is in site/', () => {
  const fs = require('node:fs');
  for (const [p, [, , via]] of Object.entries(TABLE)) {
    if (via !== 'assets') continue;
    const u = new URL(p, 'https://eagleeye.sh').pathname;
    const f = u.endsWith('/') ? `${u}index.html` : `${u}.html`;
    assert.ok(fs.existsSync(path.resolve(__dirname, '../site', `.${f}`)), `${p} -> site${f}`);
  }
});

// fix 2 (fleet#19270, the lead's item 6): /install is the whole product, /install/demo the demo viewer's old script
test('/install serves self-host/install.sh and /install/demo the demo viewer script, as text', async () => {
  const { run, hits } = await harness();
  const RAW = 'https://raw.githubusercontent.com/utopia-models/eagle-eye/main/';
  for (const [p, src] of [['/install', 'self-host/install.sh'], ['/install.sh', 'self-host/install.sh'], ['/install/', 'self-host/install.sh'],
    ['/install/demo', 'install.sh'], ['/install/demo.sh', 'install.sh']]) {
    const [status, , via, res] = await run(p);
    assert.deepEqual([status, via, hits.urls.at(-1)], [200, 'install', RAW + src], p);
    assert.equal(res.headers.get('Content-Type'), 'text/plain; charset=utf-8', p);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300', p);
    assert.equal(await res.text(), '#!/bin/sh\n', p);
  }
});

test('/install answers 502 with a shell-safe line when GitHub does not serve the script', async () => {
  const { run, hits } = await harness();
  hits.upstream = 404;
  const [status, , , res] = await run('/install');
  assert.equal(status, 502);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.match(await res.text(), /^echo "eagle-eye: .*" >&2; exit 1\n$/);
});

test('/install answers the shell-safe 502 when fetch throws or GitHub answers 200 with something that is not a script', async () => {
  const { run, hits } = await harness();
  for (const mode of ['throw', 'html']) {
    hits.upstream = mode;
    for (const p of ['/install', '/install/demo']) {
      const [status, , , res] = await run(p);
      assert.equal(status, 502, `${mode} ${p}`);
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      assert.equal(res.headers.get('Content-Type'), 'text/plain; charset=utf-8');
      assert.match(await res.text(), /^echo "eagle-eye: .*" >&2; exit 1\n$/, `${mode} ${p}`);
    }
  }
});
