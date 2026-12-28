// proxied paths and headers the site needs.
// /install is the whole product (self-host/install.sh: Docker, Postgres, the app, your sign-in); /install/demo is the demo
// viewer's script (install.sh at the root: a static feed on sample data). Both come from main's raw files, served as text.
const INSTALL = 'https://raw.githubusercontent.com/utopia-models/eagle-eye/main/self-host/install.sh';
const INSTALL_DEMO = 'https://raw.githubusercontent.com/utopia-models/eagle-eye/main/install.sh';
const INSTALLS = { '/install': INSTALL, '/install.sh': INSTALL, '/install/demo': INSTALL_DEMO, '/install/demo.sh': INSTALL_DEMO };

// a shell script as text: never an HTML page or a download prompt, and cached for five minutes so a push to main reaches curl soon.
// Anything that is not a shell script (a thrown fetch, a non-2xx, a 200 HTML page) becomes a 502 whose body is itself a safe shell line,
// so `curl eagleeye.sh/install | sh` without -f prints the reason and exits instead of running an error page.
const notScript = (why) => new Response(`echo "eagle-eye: the installer could not be fetched (${why}); try again in a minute" >&2; exit 1\n`,
  { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
async function installScript(src) {
  let text;
  try {
    const r = await fetch(src);
    if (!r.ok) return notScript(r.status);
    text = await r.text();
  } catch (_) { return notScript('network error'); }
  if (!text.startsWith('#!/bin/sh')) return notScript('not a shell script');
  return new Response(text, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}
// The demo is served from site/demo/ as static assets (UTO-15885: the jsDelivr proxy gave 530s and a feed path that 404ed).

function withHeaders(res, pathname) {
  const out = new Response(res.body, res);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if ((res.ok || res.status === 304) && /^\/(assets|vendor|fonts)\//.test(pathname)) out.headers.set('Cache-Control', 'public, max-age=604800');
  if (pathname.startsWith('/.well-known/')) {
    out.headers.set('Content-Type', 'application/json');
    out.headers.set('Cache-Control', 'public, max-age=3600');
  }
  return out;
}

// LEADS (fleet#10554, renamed from Hunts in 0.2.0): eagleeye.sh/leads lists every lead kind in one table. The page reads /leads/data.json; the worker
// builds it from the Eagle Eye server's /api/v2/hunts (Ra, behind Cloudflare Access: service token in the worker's secrets)
// and passes on only kind, title, state and posted time: no client, link, letter, contact or id leaves the private app.
// Secrets: wrangler secret put CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET (-c site-worker/wrangler.jsonc).
// Old path -> new path (0.2.0 rename; the Stripe API-versioning plan: the old name keeps working for one release).
const OLD_PATHS = {
  '/hunts': '/leads', '/hunts/data.json': '/leads/data.json', '/hunts.js': '/leads.js',
  '/roosts': '/accounts', '/roosts/data.json': '/accounts/data.json', '/roosts.js': '/accounts.js',
};
const KINDS = ['upwork', 'founder', 'cold_apps', 'sprint', 'investor'];
const VIEWS = { needs: ['building', 'recorded'], sent: ['sent'], all: [null] };   // Needs me = a VSL built or building, not sent (the app's HV.ok)

async function leadsData(url, env, ctx) {
  const view = VIEWS[url.searchParams.get('view')] ? url.searchParams.get('view') : 'needs';
  const cache = caches.default, key = new Request(`https://eagleeye.sh/leads/data.json?view=${view}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.EAGLE_API || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    return Response.json({ error: 'leads source not configured' }, { status: 503 });
  }
  const headers = { 'CF-Access-Client-Id': env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': env.CF_ACCESS_CLIENT_SECRET, Accept: 'application/json' };
  const reads = [];
  for (const kind of KINDS) for (const state of VIEWS[view]) {
    const q = new URLSearchParams({ kind, limit: '50', posted: 'all' });
    if (state) q.set('state', state);
    reads.push(fetch(`${env.EAGLE_API}/api/v2/hunts?${q}`, { headers })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`${kind} ${r.status}`))))
      .then(d => ({ kind, total: d.total || 0, items: d.items || [] })));
  }
  const got = await Promise.allSettled(reads);
  const ok = got.filter(g => g.status === 'fulfilled').map(g => g.value);
  if (!ok.length) return Response.json({ error: 'leads source unreachable' }, { status: 502 });
  const totals = {}, seen = new Set(), rows = [];
  for (const { kind, total, items } of ok) {
    totals[kind] = (totals[kind] || 0) + total;
    for (const h of items) {
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      rows.push({
        kind: KINDS.includes(h.kind) ? h.kind : kind,
        title: String(h.title || '').slice(0, 160),
        state: h.state ? { key: h.state.key || null, label: h.state.label || null } : null,
        posted_at: h.posted_at || h.found_at || null,
        fit: typeof h.founder?.fit === 'number' ? h.founder.fit : null,
      });
    }
  }
  rows.sort((a, b) => String(b.posted_at || '').localeCompare(String(a.posted_at || '')));
  const res = Response.json({ view, totals, rows, partial: ok.length < got.length, at: new Date().toISOString() },
    { headers: { 'Cache-Control': 'public, max-age=60' } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ACCOUNTS (fleet#10555, renamed from Roosts in 0.2.0): eagleeye.sh/accounts lists the people who replied or held a call (Tyler's first-reply rule: the first reply moves
// a hunt to Roosts). Built from the Eagle Eye server's /api/roosts, redacted like /leads: no name, company, message or id leaves the
// private app, only the origin, the status, how and when they connected, and the channel.
async function accountsData(env, ctx) {
  const cache = caches.default, key = new Request('https://eagleeye.sh/accounts/data.json');
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.EAGLE_API || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    return Response.json({ error: 'accounts source not configured' }, { status: 503 });
  }
  const headers = { 'CF-Access-Client-Id': env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': env.CF_ACCESS_CLIENT_SECRET, Accept: 'application/json' };
  let d;
  try {
    const r = await fetch(`${env.EAGLE_API}/api/roosts`, { headers });
    if (!r.ok) throw new Error(r.status);
    d = await r.json();
  } catch (e) { return Response.json({ error: 'accounts source unreachable' }, { status: 502 }); }
  const rows = (d.rows || []).filter(r => r.view === 'roosts' && r.connected).map(r => ({
    origin: String(r.origin || '').slice(0, 40),
    status: String(r.status || '').slice(0, 40),
    via: r.connected.via || null,
    connected_at: r.connected.at || null,
    channel: r.last?.channel || null,
    last_reply_at: r.last?.at || null,
  }));
  rows.sort((a, b) => String(b.connected_at || '').localeCompare(String(a.connected_at || '')));
  const res = Response.json({ total: rows.length, rows, at: new Date().toISOString() }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// WAITLIST (fleet#12801, product-aware in fleet#12795): the waitlist for every Utopia product (Eagle Eye hosted cloud, Eagle Live) on
// Supabase's "join the waitlist" pattern. One SQLite-backed Durable Object holds every signup: strongly consistent, so the public
// count is exact, and it needs no KV namespace or D1 database id created before the deploy. A row is
// (email lowercased, product, plan, source, created_at); the client IP is kept only as a salted hash for the rate limit. Nothing is ever
// sent to anyone: no email, no webhook, no outbound call. The Eagle Live worker (sites repo, products-site/worker/eagle-live.js) binds
// this same class (durable_objects script_name "eagleeye-site") and posts product=eagle-live from its own page, so one table holds both.
//   GET  /api/waitlist[?product=]        -> { count }   (product defaults to eagle-eye, so the front-door count feed is unchanged)
//   GET  /api/waitlist/count[?product=]  -> { count }   read-only public count feed for the front door (fleet#13461; CORS open, no-store)
//   POST /api/waitlist {email, product?, plan?, source?, leads?, intent?, company?}  -> { ok, count, already }   (company is a honeypot: humans leave it empty)
//   GET    /api/waitlist/row?email=x[&product=]  -> { row: {email, product, plan, source, at} | null }   operator readback, Bearer WAITLIST_ADMIN_TOKEN
//   DELETE /api/waitlist/row?email=x[&product=]  -> { deleted, count }                                    operator delete (test rows), Bearer WAITLIST_ADMIN_TOKEN
// The two /row routes answer 404 unless the worker secret WAITLIST_ADMIN_TOKEN is set (wrangler secret put WAITLIST_ADMIN_TOKEN
// -c site-worker/wrangler.jsonc); the IP hash is never returned.
const PLANS = ['free', 'pro', 'team'];
const PRODUCTS = ['eagle-eye', 'eagle-live'];
const DEFAULT_PRODUCT = 'eagle-eye';
const SOURCE = /^[a-z0-9][a-z0-9._:\/-]{0,63}$/;
const EMAIL = /^[^\s@<>()",;:]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const PER_IP_PER_HOUR = 10;
// START (UTO-15583, Tyler ask 9930: "Already pre-built, everything is loaded up. All you need to do is just sign in and pay for it, and then
// book a call"): eagleeye.sh/start is the one path for a person in Tyler's network. They pick the lead kinds they want (stored on their
// signup row as `leads`, a comma list from LEAD_KINDS), sign in with their email and pick a plan, then pay and book a call with Utopia.
// Payment is a Stripe Payment Link per plan, read from the worker vars CHECKOUT_PRO / CHECKOUT_TEAM (a link is public, not a secret);
// unset, /start says the checkout opens with the hosted cloud and the call is the next step. /start/config.json serves both to the page.
const LEAD_KINDS = ['upwork', 'founder', 'cold_apps', 'investor', 'local', 'network', 'custom'];
const leadsOf = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
  .map(k => String(k).trim().toLowerCase()).filter(k => LEAD_KINDS.includes(k)))].join(',');
const CALL_URL = 'https://utopiamodels.ai/call?c=eagle-eye';
// INTENT (UTO-15586, Tyler ask 9927: "they can also contact us to buy leads and to build out systems ... custom systems for them"):
// what the person wants from Utopia, stored on the row: self-serve (the pre-built app), buy-leads, custom-system. Unknown -> self-serve.
const INTENTS = ['self-serve', 'buy-leads', 'custom-system'];
const intentOf = v => (INTENTS.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : 'self-serve');
const CHECKOUT = /^https:\/\/(buy|checkout)\.stripe\.com\/[A-Za-z0-9_\/-]+$/;
const productOf = v => (PRODUCTS.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : DEFAULT_PRODUCT);

export class Waitlist {
  constructor(state) {
    this.sql = state.storage.sql;
    // v1 table: (email PRIMARY KEY, plan, at, ip), Eagle Eye only. Additive migration: copy every row into the product-aware table
    // (product eagle-eye, source pricing), then drop the old one. Idempotent: it runs only while the old shape is there.
    const cols = this.sql.exec('PRAGMA table_info(signups)').toArray().map(r => r.name);
    if (cols.length && !cols.includes('product')) {
      this.sql.exec('ALTER TABLE signups RENAME TO signups_v1');
      this.create();
      this.sql.exec(`INSERT OR IGNORE INTO signups (email, product, plan, source, at, ip) SELECT email, 'eagle-eye', plan, 'pricing', at, ip FROM signups_v1`);
      this.sql.exec('DROP TABLE signups_v1');
    } else this.create();
    // v3 (UTO-15583): the lead kinds a /start signup picked. Additive and idempotent: added only while the column is missing.
    if (!this.sql.exec('PRAGMA table_info(signups)').toArray().some(r => r.name === 'leads')) {
      this.sql.exec(`ALTER TABLE signups ADD COLUMN leads TEXT NOT NULL DEFAULT ''`);
    }
    // v4 (UTO-15586): intent. Additive and idempotent like v3.
    if (!this.sql.exec('PRAGMA table_info(signups)').toArray().some(r => r.name === 'intent')) {
      this.sql.exec(`ALTER TABLE signups ADD COLUMN intent TEXT NOT NULL DEFAULT 'self-serve'`);
    }
  }
  create() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS signups (email TEXT NOT NULL, product TEXT NOT NULL DEFAULT 'eagle-eye', plan TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'site', at TEXT NOT NULL, ip TEXT, PRIMARY KEY (email, product))`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS signups_ip_at ON signups (ip, at)`);
  }
  count(product) { return this.sql.exec('SELECT COUNT(*) AS n FROM signups WHERE product = ?', productOf(product)).one().n; }
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    const product = productOf(searchParams.get('product'));
    if (pathname === '/row') {
      const email = searchParams.get('email') || '';
      if (request.method === 'DELETE') {
        const deleted = this.sql.exec('DELETE FROM signups WHERE email = ? AND product = ?', email, product).rowsWritten > 0;
        return Response.json({ deleted, count: this.count(product) });
      }
      const rows = this.sql.exec('SELECT email, product, plan, source, leads, intent, at FROM signups WHERE email = ? AND product = ?', email, product).toArray();
      return Response.json({ row: rows[0] || null, count: this.count(product) });
    }
    if (request.method === 'GET') return Response.json({ count: this.count(product) });
    const body = await request.json();
    const email = String(body.email || '').trim().toLowerCase();
    const ip = String(body.ip || '');
    const prod = productOf(body.product);
    const plan = PLANS.includes(String(body.plan || '').toLowerCase()) ? String(body.plan).toLowerCase() : 'pro';
    const source = SOURCE.test(String(body.source || '').toLowerCase()) ? String(body.source).toLowerCase() : 'site';
    const leads = leadsOf(body.leads), intent = intentOf(body.intent);
    if (email.length > 254 || !EMAIL.test(email)) return Response.json({ ok: false, error: 'That does not look like an email address.' }, { status: 400 });
    if (this.sql.exec('SELECT 1 FROM signups WHERE email = ? AND product = ?', email, prod).toArray().length) {
      // a person coming back through /start updates the plan and lead kinds they picked; a bare waitlist re-join changes nothing
      if (leads) this.sql.exec('UPDATE signups SET plan = ?, leads = ?, source = ? WHERE email = ? AND product = ?', plan, leads, source, email, prod);
      if (body.intent) this.sql.exec('UPDATE signups SET intent = ? WHERE email = ? AND product = ?', intent, email, prod);
      return Response.json({ ok: true, already: true, count: this.count(prod) });
    }
    const since = new Date(Date.now() - 3600e3).toISOString();
    if (this.sql.exec('SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?', ip, since).one().n >= PER_IP_PER_HOUR) {
      return Response.json({ ok: false, error: 'Too many signups from this network. Try again in an hour.' }, { status: 429 });
    }
    this.sql.exec('INSERT INTO signups (email, product, plan, source, leads, intent, at, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', email, prod, plan, source, leads, intent, new Date().toISOString(), ip);
    return Response.json({ ok: true, already: false, count: this.count(prod) });
  }
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Constant-time enough for a bearer token: compare the SHA-256 of both sides, so length and prefix do not leak through timing.
async function bearerOk(request, secret) {
  const auth = request.headers.get('Authorization') || '';
  if (!secret || !auth.startsWith('Bearer ')) return false;
  const [a, b] = await Promise.all([sha256(auth.slice(7)), sha256(secret)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function waitlist(request, env, pathname) {
  const noStore = { 'Cache-Control': 'no-store' };
  if (!env.WAITLIST) return Response.json({ error: 'waitlist not configured' }, { status: 503, headers: noStore });
  const stub = env.WAITLIST.get(env.WAITLIST.idFromName('hosted-cloud'));
  if (pathname === '/api/waitlist/count') {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, ...noStore } });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return Response.json({ error: 'method not allowed' }, { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS', ...cors, ...noStore } });
    }
    const { count } = await (await stub.fetch(`https://waitlist/count?product=${productOf(new URL(request.url).searchParams.get('product'))}`)).json();
    return Response.json({ count, at: new Date().toISOString() }, { headers: { ...cors, ...noStore } });
  }
  if (pathname === '/api/waitlist/row') {
    if (!env.WAITLIST_ADMIN_TOKEN) return new Response('Not found', { status: 404, headers: noStore });
    if (!(await bearerOk(request, env.WAITLIST_ADMIN_TOKEN))) return Response.json({ error: 'unauthorized' }, { status: 401, headers: noStore });
    if (request.method !== 'GET' && request.method !== 'DELETE') {
      return Response.json({ error: 'method not allowed' }, { status: 405, headers: { Allow: 'GET, DELETE', ...noStore } });
    }
    const email = String(new URL(request.url).searchParams.get('email') || '').trim().toLowerCase();
    if (!email) return Response.json({ error: 'email is required' }, { status: 400, headers: noStore });
    const r = await stub.fetch(`https://waitlist/row?email=${encodeURIComponent(email)}&product=${productOf(new URL(request.url).searchParams.get('product'))}`, { method: request.method });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', ...noStore } });
  }
  if (request.method === 'GET' || request.method === 'HEAD') {
    const r = await stub.fetch(`https://waitlist/count?product=${productOf(new URL(request.url).searchParams.get('product'))}`);
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', ...noStore } });
  }
  if (request.method !== 'POST') return Response.json({ error: 'method not allowed' }, { status: 405, headers: { Allow: 'GET, POST', ...noStore } });
  const origin = request.headers.get('Origin');
  let originHost = null;
  try { originHost = origin ? new URL(origin).host : null; } catch (_) { originHost = 'invalid'; }
  if (originHost && originHost !== new URL(request.url).host && !['eagleeye.sh', 'www.eagleeye.sh'].includes(originHost) && !/^localhost(:\d+)?$/.test(originHost)) {
    return Response.json({ ok: false, error: 'cross-site post refused' }, { status: 403, headers: noStore });
  }
  let body = {};
  const type = request.headers.get('Content-Type') || '';
  try {
    if (type.includes('application/json')) body = await request.json();
    else { const fd = await request.formData(); body = Object.fromEntries(fd); body.leads = fd.getAll('leads'); }
  } catch (_) { return Response.json({ ok: false, error: 'unreadable form' }, { status: 400, headers: noStore }); }
  const email = String(body.email || '').trim().toLowerCase();
  const plan = PLANS.includes(String(body.plan || '').toLowerCase()) ? String(body.plan).toLowerCase() : 'pro';
  const product = productOf(body.product);
  const source = String(body.source || 'eagleeye.sh').trim().toLowerCase();
  if (String(body.company || '').trim()) {   // honeypot filled: answer like a success, store nothing
    const r = await (await stub.fetch(`https://waitlist/count?product=${product}`)).json();
    return Response.json({ ok: true, already: false, count: r.count }, { headers: noStore });
  }
  if (email.length > 254 || !EMAIL.test(email)) {
    return Response.json({ ok: false, error: 'That does not look like an email address.' }, { status: 400, headers: noStore });
  }
  const ip = await sha256(`eagleeye-waitlist:${request.headers.get('CF-Connecting-IP') || ''}`);
  const leads = leadsOf(body.leads);
  const intent = body.intent ? intentOf(body.intent) : '';   // '' = not given: a returning row keeps its intent
  const r = await stub.fetch('https://waitlist/add', { method: 'POST', body: JSON.stringify({ email, plan, ip, product, source, leads, intent }) });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', ...noStore } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (url.hostname === 'www.eagleeye.sh') {
      return Response.redirect(`https://eagleeye.sh${pathname}${url.search}`, 308);
    }
    if (pathname === '/demo') return Response.redirect(new URL('/demo/', url).href, 307);
    if (pathname.startsWith('/p/') && pathname.slice(3) && !pathname.slice(3).includes('/')) {
      return Response.redirect(`https://app.eagleeye.sh${pathname}${url.search}`, 307);
    }
    // 0.2.0 rename: Hunts -> Leads, Roosts -> Accounts. Old pages and old data URLs 301 to the new ones for this release
    // (CHANGELOG.md). The old paths are matched with or without a trailing slash or .html, and keep the query string.
    const moved = OLD_PATHS[pathname.replace(/\/$/, '').replace(/\.html$/, '')];
    if (moved) return Response.redirect(`https://eagleeye.sh${moved}${url.search}`, 301);
    if (pathname === '/api/waitlist' || pathname === '/api/waitlist/count' || pathname === '/api/waitlist/row') {
      return withHeaders(await waitlist(request, env, pathname), pathname);
    }
    if (pathname === '/start/config.json') {
      const link = v => (CHECKOUT.test(String(v || '')) ? String(v) : null);
      return withHeaders(Response.json({ checkout: { pro: link(env.CHECKOUT_PRO), team: link(env.CHECKOUT_TEAM) }, call: CALL_URL, leads: LEAD_KINDS },
        { headers: { 'Cache-Control': 'no-store' } }), pathname);
    }
    if (pathname === '/leads/data.json') return withHeaders(await leadsData(url, env, ctx), pathname);
    if (pathname === '/accounts/data.json') return withHeaders(await accountsData(env, ctx), pathname);
    const install = INSTALLS[pathname.replace(/(.)\/$/, '$1')];
    if (install) return withHeaders(await installScript(install), pathname);
    return withHeaders(await env.ASSETS.fetch(request), pathname);
  },
};
