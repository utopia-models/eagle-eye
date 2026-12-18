// ADR 0029 item 3: the speed panel (median and p90 per stage over 7 days, against the targets, with the gap) and the default variant on each hunt (the owner's recorded VSL, else the AI circle look).
import { test } from "node:test";
import assert from "node:assert/strict";
import { speedOf, stagesOf, quantile, kindOf, TARGETS } from "../src/speed.ts";
import { defaultVersion, AI_CIRCLE } from "../src/oneshot.ts";
import { defaultVideo } from "../src/v2.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z"), at = (min: number) => new Date(NOW + min * 60000).toISOString();

// a hunt row in the shape v2.ts produces, posted `p` minutes from NOW
function hunt(p: number, o: { kind?: string; text?: number; built?: number; versions?: [string, number][]; take?: number; check?: number; recorded?: number; autoIntro?: boolean } = {}) {
  return {
    id: "h" + p, kind: o.kind ?? "upwork", posted_at: at(p),
    timeline: [{ key: "posted", at: at(p), text_at: o.text != null ? at(p + o.text) : null }, { key: "built", at: o.built != null ? at(p + o.built) : null },
      { key: "recorded", at: o.recorded != null ? at(p + o.recorded) : null, auto_intro: !!o.autoIntro }, { key: "sent", at: null }],
    oneshot: { kind: o.kind === "founder" ? "founder" : "upwork", versions: (o.versions ?? []).map(([id, m], i) => ({ n: i + 1, variant_id: id, variant_name: id === AI_CIRCLE ? "AI circle" : null, rendered_at: at(p + m) })) },
    build: { stages: [...(o.take != null ? [{ stage: "take_end", at: at(p + o.take), ok: true }] : []), ...(o.check != null ? [{ stage: "check", at: at(p + o.check), ok: true }] : [])] },
    video: null,
  };
}
const S = (out: ReturnType<typeof speedOf>, k: string) => out.stages.find(s => s.key === k)!;

test("quantile: median and p90 interpolate between ranks", () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([4], 0.9), 4);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.9), 90);
});

test("median, p90 and gap per stage against the targets", () => {
  const rows = [
    hunt(-60, { text: 3, built: 12, versions: [[AI_CIRCLE, 20]], take: 40, check: 46 }),
    hunt(-120, { text: 4, built: 15, versions: [[AI_CIRCLE, 28], ["FULL-CIRCLE-SUB-DEMO", 70]], take: 50, check: 58 }),
    hunt(-180, { text: 9, built: 20, versions: [[AI_CIRCLE, 45]], take: 60, check: 75 }),
    hunt(-240, { kind: "founder", text: 6, built: 30, versions: [["FOUNDER-PERSONAL", 90]] }),
  ];
  const out = speedOf(rows, NOW);
  assert.equal(out.hunts, 4);
  assert.deepEqual(out.by_kind, { upwork: 3, founder: 1 });
  assert.deepEqual(out.targets, TARGETS);

  const r = S(out, "resume");
  assert.equal(r.n, 4); assert.equal(r.median_min, 5); assert.equal(r.target_min, 5); assert.equal(r.gap_min, 0); assert.equal(r.over, 2);   // 3,4,6,9
  assert.equal(r.p90_min, 8.1); assert.equal(r.gap_p90_min, 3.1);

  const ai = S(out, "vsl:" + AI_CIRCLE);
  assert.equal(ai.n, 3); assert.equal(ai.median_min, 28); assert.equal(ai.target_min, 30); assert.equal(ai.gap_min, -2); assert.equal(ai.over, 1);
  assert.match(ai.label, /AI circle/); assert.equal(ai.variant_id, AI_CIRCLE);
  const any = S(out, "ai_vsl");   // the first AI look on each hunt: 20, 28, 45
  assert.equal(any.n, 3); assert.equal(any.median_min, 28); assert.equal(any.gap_min, -2);
  assert.equal(S(out, "vsl:FULL-CIRCLE-SUB-DEMO").target_min, null);   // a look the owner records is not held to the 30 min AI target
  assert.equal(S(out, "vsl:FOUNDER-PERSONAL").n, 1);

  const f = S(out, "finished");
  assert.equal(f.from, "take"); assert.equal(f.n, 3); assert.equal(f.median_min, 8); assert.equal(f.target_min, 10); assert.equal(f.gap_min, -2); assert.equal(f.over, 1);   // 6, 8, 15
  assert.equal(S(out, "take").median_min, 50);
  assert.equal(S(out, "build").median_min, 17.5);

  // panel order: resume, build, the VSL looks (AI first), take, finished
  const keys = out.stages.map(s => s.key);
  assert.ok(keys.indexOf("resume") < keys.indexOf("build") && keys.indexOf("build") < keys.indexOf("vsl:" + AI_CIRCLE) && keys.indexOf("vsl:" + AI_CIRCLE) < keys.indexOf("vsl:FULL-CIRCLE-SUB-DEMO")
    && keys.indexOf("vsl:FOUNDER-PERSONAL") < keys.indexOf("take") && keys.indexOf("take") < keys.indexOf("finished"));
});

test("only Upwork + founder hunts posted in the last 7 days count", () => {
  const rows = [hunt(-60, { text: 2 }), hunt(-8 * 24 * 60, { text: 50 }), { ...hunt(-30, { text: 40 }), kind: "job", oneshot: null }, hunt(30, { text: 40 })];
  const out = speedOf(rows, NOW);
  assert.equal(out.hunts, 1);
  assert.equal(S(out, "resume").median_min, 2);
});

test("an empty week still shows every targeted stage, with no number and no gap", () => {
  const out = speedOf([], NOW);
  for (const k of ["resume", "ai_vsl", "finished"]) { const s = S(out, k); assert.equal(s.n, 0); assert.equal(s.median_min, null); assert.equal(s.gap_min, null); assert.ok(s.target_min); }
});

test("stage times: a clock never runs backwards; the take falls back to a video the owner recorded, never an AI intro", () => {
  assert.equal(stagesOf(hunt(-60, { text: -5 })).find(s => s.key === "resume"), undefined);
  const owner = (o: any) => { const h: any = hunt(-60, o); h.oneshot.voice = "owner"; return h; };
  assert.equal(stagesOf(owner({ recorded: 25 })).find(s => s.key === "take")?.minutes, 25);
  assert.equal(stagesOf(owner({ recorded: 25, autoIntro: true })).find(s => s.key === "take"), undefined);
  assert.equal(stagesOf(hunt(-60, { recorded: 25 })).find(s => s.key === "take"), undefined);   // an AI-voiced job's Recorded step is an AI render, not a take
  const up: any = hunt(-60, { check: 40 }); up.build.stages.unshift({ stage: "upload", at: at(-60 + 31), seconds: 60, ok: true });   // the take landed at +30 (upload ended +31 after 60 s)
  assert.equal(stagesOf(up).find(s => s.key === "take")?.minutes, 30);
  assert.equal(stagesOf(up).find(s => s.key === "finished")?.minutes, 10);
  assert.equal(kindOf({ kind: "job", oneshot: { kind: "founder" } }), "founder");
  assert.equal(kindOf({ kind: "job", oneshot: null }), null);
});

test("default variant: only the owner's recorded VSL; no AI render is ever the default (UTO-7864)", () => {
  const v = (n: number, id: string, voice: "ai" | "owner", video = true) => ({ n, variant_id: id, voice, video: video ? "/v/" + n : null });
  assert.equal(defaultVersion([v(1, "FULL-CIRCLE-SUB-DEMO", "owner"), v(2, AI_CIRCLE, "ai"), v(3, "AUTO-ORB-3TAB", "ai")]), 1);
  assert.equal(defaultVersion([v(1, "AUTO-ORB-3TAB", "ai"), v(2, AI_CIRCLE, "ai"), v(3, "AUTO-INTRO-1", "ai")]), null);
  assert.equal(defaultVersion([v(1, "AUTO-ORB-3TAB", "ai")]), null);   // hunt 4614 shape
  assert.equal(defaultVersion([v(1, "AUTO-ORB-3TAB", "owner"), v(2, AI_CIRCLE, "ai")]), null);   // live 4614 shape 12-05: the catalog says voice owner for AUTO-ORB-3TAB, but it is a render, not his take
  assert.equal(defaultVersion([v(1, "FULL-3TAB", "owner", false), v(2, AI_CIRCLE, "ai")]), null);   // a version with no video cannot be the default
  assert.equal(defaultVersion([]), null);
});

test("default video: the owner's take or the sent one stays; an unsent AI render is never the default", () => {
  const ai: any = { default_version: null, versions: [{ n: 1, variant_id: "AUTO-ORB-3TAB", video: "/v/1", voice: "ai" }] };
  const ty: any = { default_version: 2, versions: [ai.versions[0], { n: 2, variant_id: "FULL-3TAB", video: "/v/2", voice: "owner", rendered_at: at(0) }] };
  assert.equal(defaultVideo({ url: "/api/vsl/file/take", auto_intro: false }, ai).url, "/api/vsl/file/take");
  assert.equal(defaultVideo({ url: "/api/vsl/file/intro", auto_intro: true, sent_at: at(-5) }, ai).url, "/api/vsl/file/intro");
  assert.equal(defaultVideo({ url: "/api/vsl/file/intro", auto_intro: true }, ai), null);   // only an old AI render: no default video
  assert.equal(defaultVideo(null, ai), null);
  const d = defaultVideo({ url: "/api/vsl/file/intro", auto_intro: true }, ty);   // the owner's take exists: it is the default
  assert.equal(d.url, "/v/2"); assert.equal(d.version, 2); assert.equal(d.auto_intro, false);
  assert.equal(defaultVideo(null, null), null);
});

test("UTO-20558 apply_latency_minutes: per-lane median post -> text and post -> video against 5 / 30", () => {
  const rows = [hunt(-100, { text: 2, versions: [["AUTO-x", 20]] }), hunt(-90, { text: 4, versions: [["AUTO-x", 40], ["V1", 25]] }), hunt(-80, { kind: "founder", text: 9, versions: [["AUTO-x", 12]] }), hunt(-70, { kind: "founder" })];
  const a = speedOf(rows, NOW).apply_latency_minutes;
  assert.equal(a.lanes.upwork.text.median_min, 3); assert.equal(a.lanes.upwork.text.ok, true);
  assert.equal(a.lanes.upwork.video.median_min, 22.5); assert.equal(a.lanes.upwork.video.ok, true);
  assert.equal(a.lanes.startups.text.ok, false);
  assert.equal(a.lanes.startups.video.median_min, 12);
  assert.equal(a.ok, false);
  assert.equal(speedOf([], NOW).apply_latency_minutes.ok, null);   // no hunts: unknown, not a pass
});
