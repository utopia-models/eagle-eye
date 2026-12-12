var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var INSTALL = "https://raw.githubusercontent.com/utopia-models/eagle-eye/main/install.sh";
var DEMO = "https://cdn.jsdelivr.net/gh/utopia-models/eagle-eye@main/";
function withHeaders(res, pathname) {
  const out = new Response(res.body, res);
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (/^\/(assets|vendor|fonts)\//.test(pathname)) out.headers.set("Cache-Control", "public, max-age=604800");
  if (pathname.startsWith("/.well-known/")) {
    out.headers.set("Content-Type", "application/json");
    out.headers.set("Cache-Control", "public, max-age=3600");
  }
  return out;
}
__name(withHeaders, "withHeaders");
var OLD_PATHS = {
  "/hunts": "/leads",
  "/hunts/data.json": "/leads/data.json",
  "/hunts.js": "/leads.js",
  "/roosts": "/accounts",
  "/roosts/data.json": "/accounts/data.json",
  "/roosts.js": "/accounts.js"
};
var KINDS = ["upwork", "founder", "cold_apps", "sprint", "investor"];
var VIEWS = { needs: ["building", "recorded"], sent: ["sent"], all: [null] };
async function leadsData(url, env, ctx) {
  const view = VIEWS[url.searchParams.get("view")] ? url.searchParams.get("view") : "needs";
  const cache = caches.default, key = new Request(`https://eagleeye.sh/leads/data.json?view=${view}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.EAGLE_API || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    return Response.json({ error: "leads source not configured" }, { status: 503 });
  }
  const headers = { "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID, "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET, Accept: "application/json" };
  const reads = [];
  for (const kind of KINDS) for (const state of VIEWS[view]) {
    const q = new URLSearchParams({ kind, limit: "50", posted: "all" });
    if (state) q.set("state", state);
    reads.push(fetch(`${env.EAGLE_API}/api/v2/hunts?${q}`, { headers }).then((r) => r.ok ? r.json() : Promise.reject(new Error(`${kind} ${r.status}`))).then((d) => ({ kind, total: d.total || 0, items: d.items || [] })));
  }
  const got = await Promise.allSettled(reads);
  const ok = got.filter((g) => g.status === "fulfilled").map((g) => g.value);
  if (!ok.length) return Response.json({ error: "leads source unreachable" }, { status: 502 });
  const totals = {}, seen = /* @__PURE__ */ new Set(), rows = [];
  for (const { kind, total, items } of ok) {
    totals[kind] = (totals[kind] || 0) + total;
    for (const h of items) {
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      rows.push({
        kind: KINDS.includes(h.kind) ? h.kind : kind,
        title: String(h.title || "").slice(0, 160),
        state: h.state ? { key: h.state.key || null, label: h.state.label || null } : null,
        posted_at: h.posted_at || h.found_at || null,
        fit: typeof h.founder?.fit === "number" ? h.founder.fit : null
      });
    }
  }
  rows.sort((a, b) => String(b.posted_at || "").localeCompare(String(a.posted_at || "")));
  const res = Response.json(
    { view, totals, rows, partial: ok.length < got.length, at: (/* @__PURE__ */ new Date()).toISOString() },
    { headers: { "Cache-Control": "public, max-age=60" } }
  );
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
__name(leadsData, "leadsData");
async function accountsData(env, ctx) {
  const cache = caches.default, key = new Request("https://eagleeye.sh/accounts/data.json");
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.EAGLE_API || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) {
    return Response.json({ error: "accounts source not configured" }, { status: 503 });
  }
  const headers = { "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID, "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET, Accept: "application/json" };
  let d;
  try {
    const r = await fetch(`${env.EAGLE_API}/api/roosts`, { headers });
    if (!r.ok) throw new Error(r.status);
    d = await r.json();
  } catch (e) {
    return Response.json({ error: "accounts source unreachable" }, { status: 502 });
  }
  const rows = (d.rows || []).filter((r) => r.view === "roosts" && r.connected).map((r) => ({
    origin: String(r.origin || "").slice(0, 40),
    status: String(r.status || "").slice(0, 40),
    via: r.connected.via || null,
    connected_at: r.connected.at || null,
    channel: r.last?.channel || null,
    last_reply_at: r.last?.at || null
  }));
  rows.sort((a, b) => String(b.connected_at || "").localeCompare(String(a.connected_at || "")));
  const res = Response.json({ total: rows.length, rows, at: (/* @__PURE__ */ new Date()).toISOString() }, { headers: { "Cache-Control": "public, max-age=60" } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
__name(accountsData, "accountsData");
var PLANS = ["free", "pro", "team"];
var PRODUCTS = ["eagle-eye", "eagle-live"];
var DEFAULT_PRODUCT = "eagle-eye";
var SOURCE = /^[a-z0-9][a-z0-9._:\/-]{0,63}$/;
var EMAIL = /^[^\s@<>()",;:]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
var PER_IP_PER_HOUR = 10;
var LEAD_KINDS = ["upwork", "founder", "cold_apps", "investor", "local", "network", "custom"];
var leadsOf = /* @__PURE__ */ __name((v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(",")).map((k) => String(k).trim().toLowerCase()).filter((k) => LEAD_KINDS.includes(k)))].join(","), "leadsOf");
var CALL_URL = "https://utopiamodels.ai/call?c=eagle-eye";
var INTENTS = ["self-serve", "buy-leads", "custom-system"];
var intentOf = /* @__PURE__ */ __name((v) => INTENTS.includes(String(v || "").toLowerCase()) ? String(v).toLowerCase() : "self-serve", "intentOf");
var CHECKOUT = /^https:\/\/(buy|checkout)\.stripe\.com\/[A-Za-z0-9_\/-]+$/;
var productOf = /* @__PURE__ */ __name((v) => PRODUCTS.includes(String(v || "").toLowerCase()) ? String(v).toLowerCase() : DEFAULT_PRODUCT, "productOf");
var Waitlist = class {
  static {
    __name(this, "Waitlist");
  }
  constructor(state) {
    this.sql = state.storage.sql;
    const cols = this.sql.exec("PRAGMA table_info(signups)").toArray().map((r) => r.name);
    if (cols.length && !cols.includes("product")) {
      this.sql.exec("ALTER TABLE signups RENAME TO signups_v1");
      this.create();
      this.sql.exec(`INSERT OR IGNORE INTO signups (email, product, plan, source, at, ip) SELECT email, 'eagle-eye', plan, 'pricing', at, ip FROM signups_v1`);
      this.sql.exec("DROP TABLE signups_v1");
    } else this.create();
    if (!this.sql.exec("PRAGMA table_info(signups)").toArray().some((r) => r.name === "leads")) {
      this.sql.exec(`ALTER TABLE signups ADD COLUMN leads TEXT NOT NULL DEFAULT ''`);
    }
    if (!this.sql.exec("PRAGMA table_info(signups)").toArray().some((r) => r.name === "intent")) {
      this.sql.exec(`ALTER TABLE signups ADD COLUMN intent TEXT NOT NULL DEFAULT 'self-serve'`);
    }
  }
  create() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS signups (email TEXT NOT NULL, product TEXT NOT NULL DEFAULT 'eagle-eye', plan TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'site', at TEXT NOT NULL, ip TEXT, PRIMARY KEY (email, product))`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS signups_ip_at ON signups (ip, at)`);
  }
  count(product) {
    return this.sql.exec("SELECT COUNT(*) AS n FROM signups WHERE product = ?", productOf(product)).one().n;
  }
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    const product = productOf(searchParams.get("product"));
    if (pathname === "/row") {
      const email2 = searchParams.get("email") || "";
      if (request.method === "DELETE") {
        const deleted = this.sql.exec("DELETE FROM signups WHERE email = ? AND product = ?", email2, product).rowsWritten > 0;
        return Response.json({ deleted, count: this.count(product) });
      }
      const rows = this.sql.exec("SELECT email, product, plan, source, leads, intent, at FROM signups WHERE email = ? AND product = ?", email2, product).toArray();
      return Response.json({ row: rows[0] || null, count: this.count(product) });
    }
    if (request.method === "GET") return Response.json({ count: this.count(product) });
    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const ip = String(body.ip || "");
    const prod = productOf(body.product);
    const plan = PLANS.includes(String(body.plan || "").toLowerCase()) ? String(body.plan).toLowerCase() : "pro";
    const source = SOURCE.test(String(body.source || "").toLowerCase()) ? String(body.source).toLowerCase() : "site";
    const leads = leadsOf(body.leads), intent = intentOf(body.intent);
    if (email.length > 254 || !EMAIL.test(email)) return Response.json({ ok: false, error: "That does not look like an email address." }, { status: 400 });
    if (this.sql.exec("SELECT 1 FROM signups WHERE email = ? AND product = ?", email, prod).toArray().length) {
      if (leads) this.sql.exec("UPDATE signups SET plan = ?, leads = ?, source = ? WHERE email = ? AND product = ?", plan, leads, source, email, prod);
      if (body.intent) this.sql.exec("UPDATE signups SET intent = ? WHERE email = ? AND product = ?", intent, email, prod);
      return Response.json({ ok: true, already: true, count: this.count(prod) });
    }
    const since = new Date(Date.now() - 36e5).toISOString();
    if (this.sql.exec("SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?", ip, since).one().n >= PER_IP_PER_HOUR) {
      return Response.json({ ok: false, error: "Too many signups from this network. Try again in an hour." }, { status: 429 });
    }
    this.sql.exec("INSERT INTO signups (email, product, plan, source, leads, intent, at, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", email, prod, plan, source, leads, intent, (/* @__PURE__ */ new Date()).toISOString(), ip);
    return Response.json({ ok: true, already: false, count: this.count(prod) });
  }
};
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256, "sha256");
async function bearerOk(request, secret) {
  const auth = request.headers.get("Authorization") || "";
  if (!secret || !auth.startsWith("Bearer ")) return false;
  const [a, b] = await Promise.all([sha256(auth.slice(7)), sha256(secret)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
__name(bearerOk, "bearerOk");
async function waitlist(request, env, pathname) {
  const noStore = { "Cache-Control": "no-store" };
  if (!env.WAITLIST) return Response.json({ error: "waitlist not configured" }, { status: 503, headers: noStore });
  const stub = env.WAITLIST.get(env.WAITLIST.idFromName("hosted-cloud"));
  if (pathname === "/api/waitlist/count") {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, ...noStore } });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return Response.json({ error: "method not allowed" }, { status: 405, headers: { Allow: "GET, HEAD, OPTIONS", ...cors, ...noStore } });
    }
    const { count } = await (await stub.fetch(`https://waitlist/count?product=${productOf(new URL(request.url).searchParams.get("product"))}`)).json();
    return Response.json({ count, at: (/* @__PURE__ */ new Date()).toISOString() }, { headers: { ...cors, ...noStore } });
  }
  if (pathname === "/api/waitlist/row") {
    if (!env.WAITLIST_ADMIN_TOKEN) return new Response("Not found", { status: 404, headers: noStore });
    if (!await bearerOk(request, env.WAITLIST_ADMIN_TOKEN)) return Response.json({ error: "unauthorized" }, { status: 401, headers: noStore });
    if (request.method !== "GET" && request.method !== "DELETE") {
      return Response.json({ error: "method not allowed" }, { status: 405, headers: { Allow: "GET, DELETE", ...noStore } });
    }
    const email2 = String(new URL(request.url).searchParams.get("email") || "").trim().toLowerCase();
    if (!email2) return Response.json({ error: "email is required" }, { status: 400, headers: noStore });
    const r2 = await stub.fetch(`https://waitlist/row?email=${encodeURIComponent(email2)}&product=${productOf(new URL(request.url).searchParams.get("product"))}`, { method: request.method });
    return new Response(r2.body, { status: r2.status, headers: { "Content-Type": "application/json", ...noStore } });
  }
  if (request.method === "GET" || request.method === "HEAD") {
    const r2 = await stub.fetch(`https://waitlist/count?product=${productOf(new URL(request.url).searchParams.get("product"))}`);
    return new Response(r2.body, { status: r2.status, headers: { "Content-Type": "application/json", ...noStore } });
  }
  if (request.method !== "POST") return Response.json({ error: "method not allowed" }, { status: 405, headers: { Allow: "GET, POST", ...noStore } });
  const origin = request.headers.get("Origin");
  let originHost = null;
  try {
    originHost = origin ? new URL(origin).host : null;
  } catch (_) {
    originHost = "invalid";
  }
  if (originHost && originHost !== new URL(request.url).host && !["eagleeye.sh", "www.eagleeye.sh"].includes(originHost) && !/^localhost(:\d+)?$/.test(originHost)) {
    return Response.json({ ok: false, error: "cross-site post refused" }, { status: 403, headers: noStore });
  }
  let body = {};
  const type = request.headers.get("Content-Type") || "";
  try {
    if (type.includes("application/json")) body = await request.json();
    else {
      const fd = await request.formData();
      body = Object.fromEntries(fd);
      body.leads = fd.getAll("leads");
    }
  } catch (_) {
    return Response.json({ ok: false, error: "unreadable form" }, { status: 400, headers: noStore });
  }
  const email = String(body.email || "").trim().toLowerCase();
  const plan = PLANS.includes(String(body.plan || "").toLowerCase()) ? String(body.plan).toLowerCase() : "pro";
  const product = productOf(body.product);
  const source = String(body.source || "eagleeye.sh").trim().toLowerCase();
  if (String(body.company || "").trim()) {
    const r2 = await (await stub.fetch(`https://waitlist/count?product=${product}`)).json();
    return Response.json({ ok: true, already: false, count: r2.count }, { headers: noStore });
  }
  if (email.length > 254 || !EMAIL.test(email)) {
    return Response.json({ ok: false, error: "That does not look like an email address." }, { status: 400, headers: noStore });
  }
  const ip = await sha256(`eagleeye-waitlist:${request.headers.get("CF-Connecting-IP") || ""}`);
  const leads = leadsOf(body.leads);
  const intent = body.intent ? intentOf(body.intent) : "";
  const r = await stub.fetch("https://waitlist/add", { method: "POST", body: JSON.stringify({ email, plan, ip, product, source, leads, intent }) });
  return new Response(r.body, { status: r.status, headers: { "Content-Type": "application/json", ...noStore } });
}
__name(waitlist, "waitlist");
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (url.hostname === "www.eagleeye.sh") {
      return Response.redirect(`https://eagleeye.sh${pathname}${url.search}`, 308);
    }
    if (pathname === "/demo") return Response.redirect(new URL("/demo/", url).href, 307);
    if (pathname.startsWith("/p/") && pathname.slice(3) && !pathname.slice(3).includes("/")) {
      return Response.redirect(`https://eagle.utopiamodels.ai${pathname}${url.search}`, 307);
    }
    const moved = OLD_PATHS[pathname.replace(/\/$/, "").replace(/\.html$/, "")];
    if (moved) return Response.redirect(`https://eagleeye.sh${moved}${url.search}`, 301);
    if (pathname === "/api/waitlist" || pathname === "/api/waitlist/count" || pathname === "/api/waitlist/row") {
      return withHeaders(await waitlist(request, env, pathname), pathname);
    }
    if (pathname === "/start/config.json") {
      const link = /* @__PURE__ */ __name((v) => CHECKOUT.test(String(v || "")) ? String(v) : null, "link");
      return withHeaders(Response.json(
        { checkout: { pro: link(env.CHECKOUT_PRO), team: link(env.CHECKOUT_TEAM) }, call: CALL_URL, leads: LEAD_KINDS },
        { headers: { "Cache-Control": "no-store" } }
      ), pathname);
    }
    if (pathname === "/leads/data.json") return withHeaders(await leadsData(url, env, ctx), pathname);
    if (pathname === "/accounts/data.json") return withHeaders(await accountsData(env, ctx), pathname);
    if (pathname === "/install" || pathname === "/install.sh") {
      return withHeaders(await fetch(INSTALL), pathname);
    }
    if (pathname.startsWith("/demo/")) {
      const sub = pathname.slice("/demo/".length) || "index.html";
      const res = withHeaders(await fetch(DEMO + sub + url.search), pathname);
      if (sub.endsWith(".html")) res.headers.set("Content-Type", "text/html; charset=utf-8");
      return res;
    }
    return withHeaders(await env.ASSETS.fetch(request), pathname);
  }
};

// ../../../../.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-iSR5I6/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-iSR5I6/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Waitlist,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
