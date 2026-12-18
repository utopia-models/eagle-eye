// fleet#8893: sign-in makes a workspace, tenancy holds, the plan and credits live on the server, the model key is sealed, the shared feed fits per workspace.
process.env.EAGLE_AUTH_TEST = "1";
process.env.EAGLE_SECRETS_KEY = "test-sealing-key-test-sealing-key";
process.env.STRIPE_TEST_KEY = "unused-test-key";
process.env.EAGLE_STRIPE_TEST_WEBHOOK_SECRET = "whsec_test";
process.env.EAGLE_PUBLIC_HOSTS = "app.test";
process.env.EAGLE_PROXY_KEY = "k".repeat(64);
const { resetDb, pool, app } = await import("./helpers.ts");
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

before(resetDb);
after(() => pool.end());
const FAKE = ["sk", "ant", "api03", "SECRETSECRETSECRET1234"].join("-");   // built at run time: a key-shaped literal in a tracked file trips the secret guard
const H = { origin: "https://app.eagleeye.sh", host: "app.test" };
const J = { "content-type": "application/json" };
const post = (path: string, body: unknown, h: Record<string, string> = {}) => app.request(path, { method: "POST", headers: { ...J, ...H, ...h }, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
async function signUp(email: string) {
  const up = await post("/api/auth/sign-up/email", { email, password: "correct-horse-battery-1", name: email.split("@")[0] });
  assert.equal(up.status, 200);
  await pool.query(`update ba_user set "emailVerified" = true where email = $1`, [email]);
  const si = await post("/api/auth/sign-in/email", { email, password: "correct-horse-battery-1" });
  assert.equal(si.status, 200);
  return cookieOf(si);
}
const get = (path: string, cookie: string, h: Record<string, string> = {}) => app.request(path, { headers: { cookie, ...H, ...h } });
const send = (method: string, path: string, cookie: string, body?: unknown) => app.request(path, { method, headers: { cookie, ...J, ...H }, body: body === undefined ? undefined : JSON.stringify(body) });

test("a first sign-in makes a workspace with a 14-day Pro trial; the forged Access header is ignored on the public host", async () => {
  const a = await signUp("dana@example.com");
  const st: any = await (await get("/api/app/state", a)).json();
  assert.equal(st.email, "dana@example.com");
  assert.equal(st.plan.plan, "pro"); assert.equal(st.plan.trial, true); assert.equal(st.onboarded, false);
  assert.equal(st.leads, 0);
  const forged = await app.request("/api/app/state", { headers: { ...H, "cf-access-authenticated-user-email": "owner@example.com" } });
  assert.equal(forged.status, 401);   // public host, no session: nobody, whatever header is sent
});

test("two workspaces: B sees none of A's leads", async () => {
  const a = await signUp("alice@example.com"), b = await signUp("bob@example.com");
  const wsA = (await pool.query("select workspace_id w from workspace_members where email = 'alice@example.com'")).rows[0].w;
  const ls = (await pool.query("select id from lead_sources where workspace_id = $1 and key = 'cold_apps'", [wsA])).rows[0].id;
  await pool.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, lane) values ($1,$2,'cold_apps','x1','Acme','Engineer', now(), 'cold_apps')`, [wsA, ls]);
  assert.equal(((await (await get("/api/app/leads", a)).json()) as any).total, 1);
  assert.equal(((await (await get("/api/app/leads", b)).json()) as any).total, 0);
  const cross = await get("/api/app/leads?workspace=nope", b);   // naming another workspace is a refusal, never A's rows
  assert.ok([401, 403, 404].includes(cross.status));
});

test("no RLS policy for eagle_app is `true` (except the three shared reference tables), and every public table has RLS", async () => {
  const bad = (await pool.query(`select tablename from pg_policies where schemaname='public' and 'eagle_app' = any(roles) and (qual = 'true' or with_check = 'true') and tablename not in ('pipelines','pipeline_stages','company_host_denylist')`)).rows;
  assert.deepEqual(bad, []);
  const bare = (await pool.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)).rows;
  assert.deepEqual(bare.map((r: any) => r.relname), []);
});

test("onboarding fits the shared feed to the person's own inputs; a Free workspace gets one lead type", async () => {
  const c = await signUp("carl@example.com");
  const wsC = (await pool.query("select workspace_id w from workspace_members where email = 'carl@example.com'")).rows[0].w;
  await pool.query(`insert into public_postings (source, external_id, kind, company, title, url, location, remote, description, posted_at) values
    ('t','1','job','Foo','Senior Python Backend Engineer','https://example.com/1','Remote',true,'python postgres aws', now()),
    ('t','2','job','Bar','Sales Account Executive','https://example.com/2','NYC',false,'quota', now()),
    ('t','3','startup','Baz','Founding Rust Engineer','https://example.com/3','Remote',true,'rust', now())`);
  assert.equal((await send("POST", "/api/onboarding", c, { leadTypes: ["cold_apps"] })).status, 400);   // nothing to fit against
  const ok: any = await (await send("POST", "/api/onboarding", c, { leadTypes: ["cold_apps", "founder"], resumeText: "Senior backend engineer. Python, Postgres, AWS. 8 years." })).json();
  assert.ok(ok.added >= 1, JSON.stringify(ok));
  const list: any = await (await get("/api/app/leads", c)).json();
  assert.ok(list.rows.some((r: any) => r.target === "Foo"));
  assert.ok(!list.rows.some((r: any) => r.target === "Bar"));   // the sales role does not fit this resume
  assert.ok(list.rows.every((r: any) => r.reason?.startsWith("Fits:")));
  assert.equal((await pool.query("select count(*)::int n from leads where workspace_id = $1", [wsC])).rows[0].n, list.total);
  await pool.query("update workspace_billing set status = 'trialing', trial_ends_at = now() - interval '1 day' where workspace_id = $1", [wsC]);   // the trial ended: Free again
  assert.equal((await send("POST", "/api/onboarding", c, { leadTypes: ["cold_apps", "founder"], resumeText: "backend engineer python" })).status, 402);
});

test("a pasted Upwork alert email becomes scored leads (no request leaves the box)", async () => {
  const c = await signUp("gail@example.com");
  await send("POST", "/api/onboarding", c, { leadTypes: ["upwork"], resumeText: "Backend engineer. Python, Postgres." });
  const mail = "New jobs for you\nPython backend engineer for a fintech API\nhttps://www.upwork.com/jobs/~01abcdef0123456789ab?referrer_url_path=x\nHourly: $60-$90/hr\n\nUnrelated bookkeeping task\nhttps://www.upwork.com/jobs/~02abcdef0123456789cd\n";
  const r: any = await (await send("POST", "/api/inbound/upwork-alert", c, { text: mail })).json();
  assert.deepEqual([r.found, r.added], [2, 2]);
  const l: any = await (await get("/api/app/leads?type=upwork", c)).json();
  assert.equal(l.total, 2);
  assert.ok(l.rows.some((x: any) => /Python backend/.test(x.signal) && x.fit >= 40));
  assert.equal(((await (await send("POST", "/api/inbound/upwork-alert", c, { text: mail })).json()) as any).added, 0);   // idempotent
});

test("the model key is sealed and never returned; a draft with no key says add a key or buy credits", async () => {
  const c = await signUp("erin@example.com");
  const wsE = (await pool.query("select workspace_id w from workspace_members where email = 'erin@example.com'")).rows[0].w;
  const ls = (await pool.query("select id from lead_sources where workspace_id = $1 and key = 'cold_apps'", [wsE])).rows[0].id;
  const lead = (await pool.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, lane) values ($1,$2,'cold_apps','e1','Acme','Engineer', now(), 'cold_apps') returning id`, [wsE, ls])).rows[0].id;
  const none = await send("POST", "/api/ai/draft", c, { leadId: lead });
  assert.equal(none.status, 402); assert.match(((await none.json()) as any).error, /key|credits/i);
  assert.equal((await send("PUT", "/api/settings/model-key", c, { key: FAKE })).status, 200);
  const g: any = await (await get("/api/settings/model-key", c)).json();
  assert.deepEqual([g.set, g.provider, g.last4], [true, "anthropic", "1234"]);
  assert.ok(!JSON.stringify(g).includes("SECRETSECRET"));
  assert.ok(!(pool && ((await pool.query("select ciphertext from workspace_secrets where workspace_id = $1", [wsE])).rows[0].ciphertext as Buffer).toString("utf8").includes("SECRETSECRET")));
  assert.equal((await send("PUT", "/api/settings/model-key", c, { key: "hello" })).status, 400);
});

test("Stripe webhook: signature required, a replay applies once, credits and plan land on the server", async () => {
  const c = await signUp("fay@example.com");
  const ws = (await pool.query("select workspace_id w from workspace_members where email = 'fay@example.com'")).rows[0].w;
  const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_1", mode: "payment", payment_status: "paid", client_reference_id: ws, metadata: { workspace_id: ws, credits: "100" } } } });
  const sign = (b: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", "whsec_test").update(`${t}.${b}`).digest("hex")}`;
  const hook = (b: string, sig: string) => app.request("/api/stripe/webhook", { method: "POST", body: b, headers: { "stripe-signature": sig, ...H } });
  assert.equal((await hook(body, "t=1,v1=bad")).status, 400);
  assert.equal((await hook(body, sign(body))).status, 200);
  assert.equal(((await (await hook(body, sign(body))).json()) as any).did, "replay");
  assert.equal(((await (await get("/api/billing/entitlements", c)).json()) as any).credits, 100);
  const sub = JSON.stringify({ id: "evt_2", type: "customer.subscription.deleted", livemode: false, data: { object: { id: "sub_1", customer: "cus_1", status: "canceled", metadata: { workspace_id: ws } } } });
  await hook(sub, sign(sub));
  assert.equal(((await (await get("/api/billing/entitlements", c)).json()) as any).plan, "free");
});

test("the shared proxy key names a person; a wrong key is nobody; the mail relay sends only sign-in mail", async () => {
  const c = await signUp("hank@example.com");
  void c;
  const K = "k".repeat(64);
  const ok: any = await (await app.request("/api/app/state", { headers: { ...H, "x-eagle-proxy-email": "hank@example.com", "x-eagle-proxy-key": K } })).json();
  assert.equal(ok.email, "hank@example.com");
  assert.equal((await app.request("/api/app/state", { headers: { ...H, "x-eagle-proxy-email": "hank@example.com", "x-eagle-proxy-key": "guess" } })).status, 401);
  const relay = (key: string, body: unknown) => app.request("/internal/mail", { method: "POST", headers: { "content-type": "application/json", "x-eagle-proxy-key": key }, body: JSON.stringify(body) });
  assert.equal((await relay("nope", { to: "a@example.org", subject: "Your Eagle Eye sign-in link", text: "x" })).status, 403);
  assert.equal((await relay(K, { to: "a@example.org", subject: "Buy now", text: "x" })).status, 400);
  assert.equal((await relay(K, { to: "a@example.org", subject: "Your Eagle Eye sign-in link", text: "x" })).status, 200);
});

test("fit: a role phrase must match the title; a bare word of it does not", async () => {
  const { scoreFit, extractProfile } = await import("../src/profile.ts");
  const p = extractProfile("Senior platform engineer. Kubernetes, AWS, Terraform.");
  assert.ok(scoreFit(p, { title: "Senior Platform Engineer", company: "A", remote: true }));
  assert.equal(scoreFit(p, { title: "Head of Admin Platform", company: "B", description: "people ops" }), null);
  assert.ok(scoreFit(extractProfile("backend engineer"), { title: "Backend Developer (Python)", company: "C" }));
});

test("UTO-20291: the public host serves assetlinks.json, so Android verifies the App Links and card links open the app on the record", async () => {
  const r = await app.request("/.well-known/assetlinks.json", { headers: H });
  assert.equal(r.status, 200);
  const j: any = await r.json();
  assert.equal(j[0].target.package_name, "com.utopia.eagleeye");
  assert.ok(j[0].relation.includes("delegate_permission/common.handle_all_urls"));
});
