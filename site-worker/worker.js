// proxied paths and headers the site needs.
const INSTALL = 'https://raw.githubusercontent.com/utopia-models/eagle-eye/main/install.sh';
// The demo is the app at the repo root (index.html + demo/data.json). The old GitHub Pages copy is gone (404), so jsDelivr serves the repo.
const DEMO = 'https://cdn.jsdelivr.net/gh/utopia-models/eagle-eye@main/';

function withHeaders(res, pathname) {
  const out = new Response(res.body, res);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (/^\/(assets|vendor|fonts)\//.test(pathname)) out.headers.set('Cache-Control', 'public, max-age=604800');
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (url.hostname === 'www.eagleeye.sh') {
      return Response.redirect(`https://eagleeye.sh${pathname}${url.search}`, 308);
    }
    if (pathname === '/demo') return Response.redirect(new URL('/demo/', url).href, 307);
    if (pathname.startsWith('/p/') && pathname.slice(3) && !pathname.slice(3).includes('/')) {
      return Response.redirect(`https://eagle.utopiamodels.ai${pathname}${url.search}`, 307);
    }
    // 0.2.0 rename: Hunts -> Leads, Roosts -> Accounts. Old pages and old data URLs 301 to the new ones for this release
    // (CHANGELOG.md). The old paths are matched with or without a trailing slash or .html, and keep the query string.
    const moved = OLD_PATHS[pathname.replace(/\/$/, '').replace(/\.html$/, '')];
    if (moved) return Response.redirect(`https://eagleeye.sh${moved}${url.search}`, 301);
    if (pathname === '/leads/data.json') return withHeaders(await leadsData(url, env, ctx), pathname);
    if (pathname === '/accounts/data.json') return withHeaders(await accountsData(env, ctx), pathname);
    if (pathname === '/install' || pathname === '/install.sh') {
      return withHeaders(await fetch(INSTALL), pathname);
    }
    if (pathname.startsWith('/demo/')) {
      // Concatenated, not resolved: a path such as /demo//host must stay under DEMO.
      const sub = pathname.slice('/demo/'.length) || 'index.html';
      const res = withHeaders(await fetch(DEMO + sub + url.search), pathname);
      if (sub.endsWith('.html')) res.headers.set('Content-Type', 'text/html; charset=utf-8');   // jsDelivr serves .html as text/plain
      return res;
    }
    return withHeaders(await env.ASSETS.fetch(request), pathname);
  },
};
