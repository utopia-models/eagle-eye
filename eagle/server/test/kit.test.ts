import { test } from "node:test";
import assert from "node:assert/strict";
import { publicKit } from "../src/kit.ts";

test("publicKit keeps every entry and drops the owner's usage", () => {
  const k = publicKit({ total: 2, used: 1, uses_readable: { hunts: true }, domains: [{ domain: "roosts", entries: [
    { id: "a", target: "A", url: "https://x", uses: 3, by_job: { upwork: 3 }, recent: [{ ref: "h1" }] }, { id: "b", uses: 0 }] }] });
  assert.equal(k.total, 2); assert.equal(k.used, 0); assert.deepEqual(k.uses_readable, {});
  assert.deepEqual(k.domains[0].entries.map((e: any) => e.id), ["a", "b"]);
  assert.equal(k.domains[0].entries[0].url, "https://x");
  assert.equal(k.domains[0].entries[0].by_job, undefined); assert.equal(k.domains[0].entries[0].recent, undefined);
  assert.equal(k.domains[0].entries[0].uses, 0);
});
