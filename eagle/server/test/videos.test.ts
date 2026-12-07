import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// Videos (fleet#6125): the tenant's video agent writes with videos:write, the signed-in UI reads /api/videos, one workspace never sees another's.
let guest = "", owner = "";
before(async () => { await resetDb(); guest = await token(["*"], "guest"); owner = await token(["*"], "owner"); });
after(async () => { await pool.end(); });

test("videos: upsert by key, partial update keeps fields, list is tenant-scoped, bad family is 422", async () => {
  assert.equal((await api(guest, "GET", "/api/videos")).body.rows.length, 0);   // empty: the UI says "No videos yet"
  const first = await api(guest, "POST", "/rest/videos", { key: "drive-1", title: "VSL: solutions architect", family: "vsl", roleFamily: "solutions architect", scriptUrl: "https://docs.example/s", driveUrl: "https://drive.example/d" });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const again = await api(guest, "POST", "/rest/videos", [{ key: "drive-1", title: "VSL: solutions architect", family: "vsl", status: "recorded", views: 3,
    usedIn: [{ kind: "application", jobId: "J-1001", label: "Acme, Solutions Architect" }] }]);
  assert.equal(again.status, 200);
  const rows = (await api(guest, "GET", "/api/videos")).body.rows;
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].status, rows[0].views, rows[0].scriptUrl, rows[0].usedIn[0].jobId], ["recorded", 3, "https://docs.example/s", "J-1001"]);
  assert.equal((await api(owner, "GET", "/api/videos")).body.rows.length, 0);    // the owner's workspace is separate
  assert.equal((await api(guest, "POST", "/rest/videos", { key: "x", title: "x", family: "podcast" })).status, 422);
  assert.equal((await api(owner, "GET", "/rest/videos")).body.data.rows.length, 0);
});
