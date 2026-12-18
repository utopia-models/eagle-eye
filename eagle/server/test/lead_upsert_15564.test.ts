// UTO-15564 replay: migration 0078 made leads a compat VIEW over leads (12-12 14:23Z). The batch upsert and the hunts upsert both read
// `(xmax = 0)` in RETURNING; a view has no system columns, so every hunt write answered 400 'column "xmax" does not exist', the cold-apps
// ingest (ats_intake.py --ingest) exited 1 on each posting and no application was stamped. This replays the founder lane's exact write.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { asOwner } from "./helpers.ts";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const founderRow = (state: string) => ({
  leadSource: "founder", externalId: "https://jobs.ashbyhq.com/canals/e6a070be-a0ca-4b8b-85c3-c753b62a458d", target: "Canals",
  signal: "Senior Software Engineer - USA", signalAt: "2026-12-12T14:00:00Z",
  details: { application: { state, submitted: state === "submitted", ats: "ashby" } },
});

test("leads is the real table (0078), and a founder batch upsert creates then updates (RETURNING old)", async () => {
  const kind = await asOwner(async tx => (await tx.query("select relkind from pg_class where oid = to_regclass('public.leads')")).rows[0]?.relkind);
  assert.equal(kind, "r", "migration 0078 ran: leads is the table");
  const a = await api(tok, "POST", "/rest/batch/leads?upsert=true", [founderRow("prepared")]);
  assert.equal(a.status < 300, true, JSON.stringify(a.body));
  assert.deepEqual(a.body.counts, { created: 1, updated: 0, unchanged: 0 });
  const b = await api(tok, "POST", "/rest/batch/leads?upsert=true", [founderRow("submitted")]);
  assert.equal(b.status < 300, true, JSON.stringify(b.body));
  assert.equal(b.body.counts.created, 0, "the second write is not a create");
  assert.equal(b.body.counts.updated + b.body.counts.unchanged, 1);
});
