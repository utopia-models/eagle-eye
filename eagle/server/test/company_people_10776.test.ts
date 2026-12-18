// Ask 10776: the lead row lists every person reached at the company with their own timeline (company_people.ts peopleOf).
import { test } from "node:test";
import assert from "node:assert/strict";
import { peopleOf } from "../src/company_people.ts";

test("every team member has their own timeline; the primary's comes from the row's columns", () => {
  const k = { sent_at: "2026-12-14T15:00:00Z", e2_at: null, e3_at: null, li_order: "-", li_state: null, li_at: null, contact: { team: [
    { name: "Ann Lee", role: "Engineering Manager", slot: "hiring_manager", email: "ann@example.com", primary: true },
    { name: "Bo Kim", role: "CTO", slot: "eng_leader", email: "bo@example.com", e1_at: "2026-12-14T15:01:00Z", e2_at: "2026-12-17T15:00:00Z", li_order: "lead-peers-li-bo-kim.json", li_state: "done", li_at: "2026-12-14T16:00:00Z" },
    { name: "Cy Dee", role: "CEO", slot: "founder", email: null, linkedin: "https://www.linkedin.com/in/cy", state: "paused", why: "someone at the company replied" },
  ] } };
  const p = peopleOf(k);
  assert.equal(p.length, 3);
  assert.deepEqual(p[0].timeline, [{ kind: "email_1", at: "2026-12-14T15:00:00Z", state: "sent" }]);
  assert.deepEqual(p[1].timeline.map(t => t.kind), ["email_1", "email_2", "linkedin_connect"]);
  assert.equal(p[1].timeline[2].state, "done");
  assert.deepEqual(p[2].timeline, [{ kind: "paused", at: null, state: "someone at the company replied" }]);
});

test("a lead from before multi-threading shows its one contact", () => {
  const p = peopleOf({ sent_at: "2026-12-12T10:00:00Z", contact: { person: { name: "Dave Vasquez", role: "CTO" }, email: "dave@example.org" } });
  assert.equal(p.length, 1);
  assert.equal((p[0] as any).primary, undefined);   // no "lead contact" (the owner 12-17)
  assert.equal(p[0].timeline[0].kind, "email_1");
});

test("people are ordered by relevance to an engineering job, never by a primary: engineers and leaders, then product / COO, then founders (the owner 12-17)", () => {
  const k = { sent_at: null, contact: { team: [
    { name: "Andrey V", role: "Founder", slot: "founder", email: "a@example.com", primary: true },
    { name: "Manuel M", role: "COO", slot: "exec", email: "m@example.com" },
    { name: "Dave S", role: "VP of Engineering", slot: "eng_leader", email: "d@example.com" },
    { name: "Arnaud G", role: "Software engineer (Core, Rust)", slot: "engineer", email: null, linkedin: "https://www.linkedin.com/in/ag" },
    { name: "Andre Z", role: "CEO & Co-Founder", slot: "founder", email: "z@example.com" },
  ] } };
  const p = peopleOf(k);
  assert.deepEqual(p.map(x => x.name), ["Dave S", "Arnaud G", "Manuel M", "Andrey V", "Andre Z"]);
  assert.ok(p.every(x => !("primary" in x)));
  assert.deepEqual(p[3].timeline, []);                                  // the founder anchor has not been written to; its columns are empty
});
