import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { resumeFor } from "../src/resume.ts";

test("resumeFor reads the resume record of the package and says the VSL is held", () => {
  const root = mkdtempSync(join(tmpdir(), "pk-")); mkdirSync(join(root, "fd-acme-1"));
  writeFileSync(join(root, "fd-acme-1", "founder-send.json"), JSON.stringify({ state: "ready_to_send", to: "a@acme.com", resume: { state: "sent", sent_at: "2026-12-02T15:04:00Z", minutes_since_post: 4, resume_url: "https://example.com/resume.pdf", subject: "s", text: "t" } }));
  const r = resumeFor("fd-acme-1", root);
  assert.equal(r?.state, "sent"); assert.equal(r?.minutes_since_post, 4); assert.equal(r?.vsl_held, true);
  assert.equal(resumeFor("../etc", root), null); assert.equal(resumeFor("nope", root), null); assert.equal(resumeFor(null, root), null);
});
