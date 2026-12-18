// the owner 12-04: a hunt row shows its real outcome (submitted / sent / replied) from applications.db and the send logs, and the resume that went with it.
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { readApplications, readUpworkSends, syncOutcomes, outcomeOf } from "../src/outcome.ts";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const URL_A = "https://jobs.ashbyhq.com/acme/1111", URL_B = "https://jobs.lever.co/beta/2222", SHA = "abcdef012345" + "0".repeat(52);
const post = (url: string, o: Record<string, unknown> = {}) => ({ leadSource: "cold_apps", externalId: url, target: "Acme", signal: "Backend Engineer", signalAt: new Date().toISOString(),
  jobPost: { title: "Backend Engineer", board: "Ashby board", postedAt: new Date().toISOString(), sourceUrl: url }, details: { link: url, post: true, fit_ok: false }, ...o });

function fixtures() {
  const dir = mkdtempSync(join(tmpdir(), "outcome-")), pdf = join(dir, "pdf"); mkdirSync(pdf);
  writeFileSync(join(pdf, SHA.slice(0, 12) + ".pdf"), "%PDF-1.4 test");
  const db = new DatabaseSync(join(dir, "applications.db"));
  db.exec(`create table application_timing (candidate_id text primary key, url text, status text, submitted_at text, result text, lead_source text);
    create table resume_ab (url text primary key, sent text, assigned text, sha256 text, submit_state text, submitted_at text)`);
  db.prepare("insert into application_timing values (?,?,?,?,?,?)").run("ashby:1111", URL_A, "submitted", "2026-12-04T08:42:32Z", JSON.stringify({ resume_variant: "TAILORED" }), "cold_apps");
  db.prepare("insert into application_timing values (?,?,?,?,?,?)").run("lever:2222", URL_B, "blocked", null, null, "cold_apps");
  db.prepare("insert into resume_ab values (?,?,?,?,?,?)").run(URL_A, "TAILORED", "TAILORED", SHA, "submitted", "2026-12-04T08:42:32Z");
  db.close();
  writeFileSync(join(dir, "upwork-send.jsonl"), JSON.stringify({ sent: true, slug: "up-x-1" }) + "\n" + JSON.stringify({ edited: true, slug: "up-y-2" }) + "\n{torn");
  return { dir, db: join(dir, "applications.db"), pdf };
}

test("readApplications: one record per URL, the resume variant and its PDF hash; the send log keeps only sent lines", () => {
  const f = fixtures();
  const apps = readApplications(f.db, f.pdf);
  return apps.then(a => {
    const A = a.find(x => x.url === URL_A)!, B = a.find(x => x.url === URL_B)!;
    assert.equal(A.submitted, true); assert.equal(A.submitted_at, "2026-12-04T08:42:32Z"); assert.equal(A.resume_variant, "TAILORED"); assert.equal(A.resume_pdf, "abcdef012345");
    assert.equal(B.submitted, false); assert.equal(B.state, "blocked"); assert.equal(B.resume_pdf, null);
    assert.deepEqual(readUpworkSends(join(f.dir, "upwork-send.jsonl")), ["up-x-1"]);
  });
});

test("syncOutcomes writes the DB's truth onto the hunt rows: a submit keeps its stage and gets its resume (never stage sent), blocked stays new, a reply -> replied; a second run touches nothing", async () => {
  const f = fixtures();
  for (const u of [URL_A, URL_B]) assert.equal((await api(tok, "POST", "/rest/leads?upsert=true", post(u))).status, 201);
  const C = "https://jobs.lever.co/gamma/3333";
  assert.equal((await api(tok, "POST", "/rest/leads?upsert=true", post(C))).status, 201);
  await asOwner(tx => tx.query("update leads set reply_status = 'replied' where external_id = $1", [C]));
  const apps = await readApplications(f.db, f.pdf);
  const r1 = await syncOutcomes({ apps, upworkSlugs: [] });
  assert.deepEqual(r1.rows, { posted: 0, application: 2, sent: 0, replied: 1 });
  const rows = await asOwner(async tx => (await tx.query("select external_id, stage, details->'application' as app from leads order by external_id")).rows);
  const by = (u: string) => rows.find((r: any) => r.external_id === u);
  assert.equal(by(URL_A).stage, "new"); assert.equal(by(URL_A).app.resume_pdf, "abcdef012345"); assert.equal(by(URL_A).app.resume_variant, "TAILORED");
  assert.equal(by(URL_B).stage, "new"); assert.equal(by(URL_B).app.state, "blocked");
  assert.equal(by(C).stage, "replied");
  const r2 = await syncOutcomes({ apps, upworkSlugs: [] });
  assert.deepEqual(r2.rows, { posted: 0, application: 0, sent: 0, replied: 0 }, "idempotent");

  // the row carries it: chip Submitted, the resume variant and its PDF link; the week list counts it as Sent even with a fit verdict of false
  const id = (await asOwner(async tx => (await tx.query("select id from leads where external_id = $1", [URL_A])).rows[0].id));
  const one = await api(tok, "GET", "/api/v2/leads/" + id);
  assert.equal(one.status, 200);
  assert.equal(one.body.outcome.key, "submitted"); assert.equal(one.body.outcome.resume.variant, "TAILORED"); assert.equal(one.body.outcome.resume.pdf, "/api/resume/pdf/abcdef012345");
  assert.notEqual(one.body.state.key, "sent", "an application is not an email: the state is never sent");
  assert.equal(one.body.timeline.find((x: any) => x.key === "recorded").state, "pending", "a cold app sends no video: Sent never implies Recorded");
  const sent = await api(tok, "GET", "/api/v2/leads?kind=cold_apps&state=sent&limit=50");
  assert.equal(sent.body.total, 0, "no email went out");
});

test("outcomeOf: replied beats submitted beats sent; an unsent application names its state; a bad hash never becomes a link", () => {
  assert.equal(outcomeOf({ stage: "replied", app: { submitted: true } }).key, "replied");
  assert.equal(outcomeOf({ stage: "sent", app: { submitted: true, submitted_at: "2026-12-04T00:00:00Z" } }).label, "Submitted");
  assert.equal(outcomeOf({ stage: "sent", sent_at: "2026-12-04T00:00:00Z" }).label, "Sent");
  assert.equal(outcomeOf({ stage: "sent", lead_source: "upwork" }).label, "Proposal sent");
  assert.equal(outcomeOf({ stage: "new", app: { state: "needs_answers" } }).label, "Needs answers");
  assert.equal(outcomeOf({ stage: "new" }).key, "new");
  assert.equal(outcomeOf({ stage: "new", app: { resume_variant: "MASTER", resume_pdf: "../../etc/pa" } }).resume?.pdf, null);
});

test("a submit stamp that overwrote the post time gets the job post's own time back", async () => {
  const U = "https://jobs.ashbyhq.com/delta/4444", posted = "2026-11-20T10:00:00Z", sub = "2026-12-04T08:00:00Z";
  assert.equal((await api(tok, "POST", "/rest/leads?upsert=true", post(U, { signalAt: sub, jobPost: { title: "Backend Engineer", board: "Ashby board", postedAt: posted, sourceUrl: U },
    details: { link: U, application: { state: "submitted", submitted: true, submitted_at: sub } } }))).status, 201);
  const r = await syncOutcomes({ apps: [], upworkSlugs: [] });
  assert.equal(r.rows.posted, 1);
  const at = await asOwner(async tx => (await tx.query("select signal_at, stage from leads where external_id = $1", [U])).rows[0]);
  assert.equal(new Date(at.signal_at).toISOString(), "2026-11-20T10:00:00.000Z"); assert.equal(at.stage, "new");
  assert.equal((await syncOutcomes({ apps: [], upworkSlugs: [] })).rows.posted, 0);
});
