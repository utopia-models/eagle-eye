// the owner 12-13 (420491): the lead's own posting's application wins over a merged role's.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { syncOutcomes, type AppRec } from "../src/outcome.ts";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

test("syncOutcomes: the lead's own posting's submit wins over a merged role's (420491), whatever order the records come in", async () => {
  const OWN = "https://jobs.lever.co/aledade/22a2f7ad", SIB = "https://jobs.lever.co/aledade/cca8c3c9";
  const at = "2026-12-11T23:58:06Z";
  const body = { leadSource: "founder", externalId: OWN, target: "aledade", signal: "Senior Security Engineer II - AI", signalAt: at,
    jobPost: { title: "Senior Security Engineer II - AI", board: "Lever", postedAt: at, sourceUrl: OWN },
    details: { link: OWN, roles: [{ external_id: OWN }, { external_id: SIB }] } };
  const r = await api(tok, "POST", "/rest/leads?upsert=true", body); assert.equal(r.status, 201);
  const rec = (url: string, sub: string): AppRec => ({ url, state: "submitted", submitted: true, submitted_at: sub, resume_variant: null, resume_assigned: null, resume_sha256: null, resume_pdf: null } as AppRec);
  for (const apps of [[rec(SIB, "2026-12-10T21:39:19Z"), rec(OWN, "2026-12-12T00:43:37Z")], [rec(OWN, "2026-12-12T00:43:37Z"), rec(SIB, "2026-12-10T21:39:19Z")]]) {
    await syncOutcomes({ apps, upworkSlugs: [] });
    const app = (await pool.query("select details->'application' as a from leads where external_id = $1", [OWN])).rows[0]?.a ?? null;
    assert.equal(app?.submitted_at, "2026-12-12T00:43:37Z"); assert.equal(app?.url, OWN);
  }
});
