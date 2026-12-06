import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { resumeFor } from "../src/resume.ts";

test("resumeFor reads <pkg>/resume.json with its timings while the touch is held and the VSL is held", () => {
  const root = mkdtempSync(join(tmpdir(), "pk-")); mkdirSync(join(root, "fd-leny-1"));
  writeFileSync(join(root, "fd-leny-1", "founder-send.json"), JSON.stringify({ state: "held", hold: "no_verified_contact", to: null }));
  writeFileSync(join(root, "fd-leny-1", "resume.json"), JSON.stringify({ state: "held", hold: "no_verified_contact", posted_at: "2026-12-02T00:27:15Z",
    due_at: "2026-12-02T00:32:15Z", vsl_ready_at: "2026-12-02T00:34:58Z", resume_url: "https://example.com/resume.pdf", subject: "s", text: "t" }));
  const r = resumeFor("fd-leny-1", root);
  assert.equal(r?.state, "held"); assert.equal(r?.hold, "no_verified_contact"); assert.equal(r?.due_at, "2026-12-02T00:32:15Z");
  assert.equal(r?.vsl_ready_at, "2026-12-02T00:34:58Z"); assert.equal(r?.vsl_held, true);
});
