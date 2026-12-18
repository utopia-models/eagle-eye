// ask 5698 (the owner: "The last line, just like we have for me, have the tmux command for entering the tmux session"):
// Each tenant carries its own tmux command in tenants/<slug>.json, /api/tmux serves the signed-in tenant's, the UI shows it as the last line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OWNER } from "../src/owner.ts";

const tenant = (slug: string) => JSON.parse(readFileSync(new URL(`../tenants/${slug}.json`, import.meta.url), "utf8"));

test("the owner has a tmux command", () => {
  assert.match(tenant(OWNER).tmux.cmd, /tmux (attach|new -A)/);
});

test("/api/tmux lives in the internal console only (Eagle products step 3): the product has no tmux bar and no route", () => {
  assert.match(readFileSync(new URL("../src/console.ts", import.meta.url), "utf8"), /app\.get\("\/api\/tmux"/);
  assert.doesNotMatch(readFileSync(new URL("../src/app.ts", import.meta.url), "utf8"), /\/api\/tmux/);
  const html = readFileSync(new URL("../../ui/static/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /id="tmux"|\/api\/tmux/);
});
