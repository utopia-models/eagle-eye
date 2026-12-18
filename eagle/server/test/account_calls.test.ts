// Every held call is one `call` touch on the account (inbound/calls/call_log.py) and lists on the account's Calls thread; the sequence dialer's own queued call touches do not.
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string, acct: string;
before(async () => {
  await resetDb(); tok = await token();
  await asOwner(async tx => {
    const ws = (await tx.query(`select id from workspaces limit 1`)).rows[0].id;
    const p = (await tx.query(`insert into people (workspace_id, full_name) values ($1, 'Yusuf') returning id`, [ws])).rows[0].id;
    acct = (await tx.query(`insert into accounts (workspace_id, person_id, kind) values ($1, $2, 'client') returning id`, [ws, p])).rows[0].id;
    const held = (pid: string, at: string, d: object) => tx.query(`insert into touches (workspace_id, account_id, channel, sent_at, provider_id, status, details) values ($1, $2, 'call', $3, $4, 'sent', $5)`, [ws, acct, at, pid, JSON.stringify(d)]);
    await held("call:a", "2026-11-28T01:00:00Z", { kind: "held_call", title: "Server setup", duration_min: 60, summary: ["one", "two"], transcript: "ME: hi", has_transcript: true });
    await held("call:b", "2026-11-29T01:00:00Z", { kind: "held_call", title: "Follow up", duration_min: 30, summary: [], transcript: "", has_transcript: false });
    await tx.query(`insert into touches (workspace_id, account_id, channel, sent_at, provider_id, status, details) values ($1, $2, 'call', now(), 'seq:x:dial_1', 'queued', '{"day":3}')`, [ws, acct]);
  });
});
after(() => pool.end());

test("an account's calls list newest first with duration, summary and transcript; a queued dial step is not a call", async () => {
  const r = await api(tok, "GET", `/rest/accounts/${acct}/calls`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body.data;
  assert.deepEqual(d.rows.map((x: any) => x.title), ["Follow up", "Server setup"]);
  assert.equal(d.rows[1].transcript, "ME: hi");
  assert.deepEqual(d.summary, { calls: 2, minutes: 90, last: "2026-11-29T01:00:00Z" });
});
