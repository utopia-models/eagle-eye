import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeOf } from "../src/v2.ts";

test("resumeOf: a hunt row carries the resume file the founder lane recorded", () => {
  assert.deepEqual(resumeOf({ resume_file: "Jane-Doe-Resume-AI.pdf", resume_sent_at: "2026-12-02T10:00:00.000Z", resume_by: "founder" }),
    { file: "Jane-Doe-Resume-AI.pdf", sent_at: "2026-12-02T10:00:00.000Z", by: "founder" });
  assert.equal(resumeOf({}), null);
});
