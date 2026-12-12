// node --experimental-sqlite site-worker/waitlist-start.test.cjs (run from the repo root; node >= 22). UTO-15586: /start stores the
// picked lead types and intent; a v1-shaped table and the product-aware table both migrate to the leads/intent columns, twice, losing no row.
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const src = require('fs').readFileSync('site-worker/worker.js', 'utf8');
const consts = src.match(/const PLANS[\s\S]*?\nconst productOf[^\n]*\n/)[0];
const cls = src.match(/export class Waitlist \{[\s\S]*?\n\}\n/)[0].replace('export class', 'class');
const Waitlist = eval(`(() => { ${consts}; return (${cls}); })()`);
function mk(setup) {
  const db = new DatabaseSync(':memory:');
  if (setup) db.exec(setup);
  const sql = { exec: (q, ...a) => { const st = db.prepare(q); if (/^\s*(select|pragma)/i.test(q)) { const rows = st.all(...a); return { toArray: () => rows, one: () => rows[0] }; } const r = st.run(...a); return { rowsWritten: r.changes, toArray: () => [] }; } };
  return { db, sql };
}
const post = (w, body) => w.fetch(new Request('https://waitlist/add', { method: 'POST', body: JSON.stringify(body) })).then(r => r.json());
const row = (w, email) => w.fetch(new Request(`https://waitlist/row?email=${email}`)).then(r => r.json());
(async () => {
  // v1 table migrates through to v2 with defaults, twice.
  const v1 = mk("CREATE TABLE signups (email TEXT PRIMARY KEY, plan TEXT NOT NULL, at TEXT NOT NULL, ip TEXT); INSERT INTO signups VALUES ('o@x.com','pro','2026-12-01','h')");
  new Waitlist({ storage: { sql: v1.sql } }); const w1 = new Waitlist({ storage: { sql: v1.sql } });
  assert.deepStrictEqual((await row(w1, 'o@x.com')).row, { email: 'o@x.com', product: 'eagle-eye', plan: 'pro', source: 'pricing', leads: '', intent: 'self-serve', at: '2026-12-01' });
  // fresh table: picks stored, unknown lead types dropped, returning user updates picks but keeps place in line.
  const f = mk(); const w = new Waitlist({ storage: { sql: f.sql } });
  let d = await post(w, { email: 'a@b.co', plan: 'team', leads: 'upwork,founder,bogus,upwork', intent: 'custom-system', source: 'eagleeye.sh/start', ip: 'i' });
  assert.strictEqual(d.ok, true); assert.strictEqual(d.already, false);
  let r = (await row(w, 'a@b.co')).row;
  assert.strictEqual(r.leads, 'upwork,founder'); assert.strictEqual(r.intent, 'custom-system'); assert.strictEqual(r.plan, 'team');
  const at = r.at;
  d = await post(w, { email: 'a@b.co', plan: 'pro', leads: 'investor', intent: 'buy-leads', ip: 'i' });
  assert.strictEqual(d.already, true); assert.strictEqual(d.count, 1);
  r = (await row(w, 'a@b.co')).row;
  assert.deepStrictEqual([r.plan, r.leads, r.intent, r.at], ['pro', 'investor', 'buy-leads', at]);
  // the old pricing form (no leads, no intent) still works and does not wipe picks.
  d = await post(w, { email: 'a@b.co', plan: 'free', ip: 'i' });
  r = (await row(w, 'a@b.co')).row; assert.deepStrictEqual([r.plan, r.leads], ['pro', 'investor']);
  await post(w, { email: 'p@q.co', plan: 'pro', ip: 'i' });
  assert.deepStrictEqual((await row(w, 'p@q.co')).row.intent, 'self-serve');
  console.log('ok waitlist-start');
})().catch(e => { console.error(e); process.exit(1); });
