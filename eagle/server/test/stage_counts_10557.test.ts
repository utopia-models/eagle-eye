// fleet#10557: the stage counts Eagle Eye shows are written back to the stage_counts domain records and read back equal.
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

test("stage counts stored in SQL equal the counts the API shows", async () => {
  const a = (await api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: "~sc1", target: "A", huntType: "upwork" }))).body.data.createHuntItem;
  await api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: "~sc2", target: "B", huntType: "upwork" }));
  await api(tok, "PATCH", `/rest/huntItems/${a.id}`, { stage: "sent" });
  const r = await api(tok, "POST", "/api/stage-counts/refresh?workspace=owner", {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const stored = (await pool.query(`select pipeline, stage, open_n, total_n from stage_counts`)).rows;
  const sql = (p: string, s: string) => stored.find((x: any) => x.pipeline === p && x.stage === s);
  assert.equal(sql("sales", "posted").total_n, 1);
  assert.equal(sql("sales", "text_sent").total_n, 1);
  const g = (await api(null, "GET", "/api/stage-counts?workspace=owner")).body.stageCounts;
  for (const x of g) assert.equal(sql(x.pipeline, x.stage).total_n, x.total);
  const roosts = (await api(null, "GET", "/api/roosts?workspace=owner")).body;
  assert.deepEqual(roosts.stageCounts.map((x: any) => [x.pipeline, x.stage, x.total]), g.map((x: any) => [x.pipeline, x.stage, x.total]));
  const sales = roosts.pipelines.find((p: any) => p.key === "sales");
  assert.equal(sales.total, roosts.stageCounts.filter((x: any) => x.pipeline === "sales").reduce((n: number, x: any) => n + x.total, 0));
});
