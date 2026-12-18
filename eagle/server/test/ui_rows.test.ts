// knowledge#19942: one alert-mail row with no planned format blanked every hunt (TypeError in shared.js postRow). The page's own
// build() runs here on such a feed and must return the row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

test("an Upwork post row without oneshot or oneshot_type builds a row", () => {
  const stub: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : stub), apply: () => stub, construct: () => stub });
  const ctx: any = { location: { hostname: "localhost", hash: "", search: "" }, window: {}, document: stub, matchMedia: stub, Intl, Date, console, setTimeout, addEventListener: stub, localStorage: stub, navigator: stub };
  const src = readFileSync(new URL("../../ui/static/opt/shared.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("  function build(d) {"), src.indexOf("  let DATA = null;"));
  const head = src.slice(src.indexOf("  // what is BUILT"), src.indexOf("  function build(d) {"));
  const build = vm.runInNewContext(`(() => {${head}\n${body}\nreturn build;})()`, ctx);
  const out = build({ hunts: [{ id: "upwork", feed: [{ post: true, what: "Python API", co: "Upwork client", ts: "2026-11-27T01:00:00Z" }] }], accounts: [], rejected: [] });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].oneshot.label, "Demo · not built");
});
