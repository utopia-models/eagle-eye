// the owner 12-12: "see the full pipeline for each lead". ONE pipeline for the lead page, computed here so the web page and the Android app draw the same stages
// (copy of a CRM's activity timeline: HubSpot record activities, Twenty TimelineActivity; kit pcrm-twenty-person-timeline-model). Each stage is the lead's own activity:
//   found -> fit -> applied -> demo -> video -> outreach (email / proposal) -> reply -> call
// Build internals (agent names, build versions, stage timings) stay out. Pure over the v2 row plus what pipelineData reads from the DB.
import { rewriteDemoHost } from "./demo_url.ts";
import { withWorkspace } from "./db.ts";
import { OWNER } from "./owner.ts";
import { tenantConfig } from "./tenant.ts";

export type PipeItem = { what: string; at: string | null; detail: string | null };
export type PipeStage = { key: "found" | "fit" | "applied" | "demo" | "video" | "outreach" | "reply" | "call"; label: string; state: "done" | "pending" | "none"; at: string | null; detail: string | null; href: string | null; items: PipeItem[] };
export type PipeData = {
  touches: { step: string | null; channel: string; status: string; sent_at: string | null; due_at: string | null; opened_at: string | null; watched_s: number | null; to: string | null; label: string | null }[];
  replies: { at: string; cls: string | null; sender: string | null; text: string }[];
  doc: { for_page?: { url?: string; live?: boolean; at?: string } | null; full_take?: string | null; full_ready_at?: string | null; voice?: string | null; send_result?: { at?: string; detail?: string; result?: string } | null;
    application_result?: { at?: string; state?: string; detail?: string } | null } | null;
  versions: { n: number; at: string | null; variant: string | null; final: boolean }[];
  views: { n: number; last_at: string | null; max_pct: number | null; watched_s: number | null };
};

const who = (t: string | null) => t ? t.replace(/^LinkedIn:\s*/, "").replace(/\s*\(the desk finds.*$/, "") : null;
const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const EMAIL_STEP: Record<string, string> = { e1: "Utopia email step 1", e2: "Utopia email step 2", e3: "Utopia email step 3" };
const clip = (s: unknown, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const day = (a: string | null) => a ? a.slice(0, 10) : "";

export function pipelineOf(row: any, d: PipeData): PipeStage[] {
  const S = (key: PipeStage["key"], label: string, state: PipeStage["state"], at: string | null, detail: string | null, href: string | null = null, items: PipeItem[] = []): PipeStage => ({ key, label, state, at, detail, href, items });
  const out: PipeStage[] = [];
  const sum = row.summary ?? {};

  // 1 found / posted
  const posted = row.posted_at ?? null, found = row.found_at ?? null;
  out.push(S("found", "Lead", posted || found ? "done" : "none", posted ?? found, [row.source ? "via " + row.source : null, posted && found ? "posted " + day(posted) : null].filter(Boolean).join(", ") || null, row.url ?? null));

  // 2 fit
  const fit = sum.fit?.score ?? null;
  out.push(S("fit", "Fit", fit == null ? "none" : "done", null, fit == null ? "No score recorded" : String(fit) + (sum.fit?.why ? ": " + clip(sum.fit.why, 140) : "")));

  // 3 applied (the ATS confirmation)
  const app = row.application ?? null, ar = d.doc?.application_result ?? null;
  const submitted = !!app?.submitted || ar?.state === "already_submitted";
  if (submitted) out.push(S("applied", "Applied", "done", app?.submitted_at ?? ar?.at ?? null, "Submitted" + (app?.confirm_state ? ", confirmation " + app.confirm_state : ""), row.url ?? null));
  else if ((app?.state && app.state !== "none") || (ar?.state && ar.state !== "none")) out.push(S("applied", "Applied", "pending", ar?.at ?? null, clip(String(app?.state ?? ar?.state).replace(/_/g, " ") + (ar?.detail ? ": " + ar.detail : ""), 140)));
  else out.push(S("applied", "Applied", "none", null, row.kind === "upwork" ? "Upwork proposal, no ATS form" : "No application on record"));

  // 4 demo built (the /for/ page)
  const forPage = d.doc?.for_page?.url ?? null, demo = rewriteDemoHost(row.demo_url ?? row.oneshot?.demo_url ?? null);
  out.push(S("demo", "Demo built", forPage || demo ? "done" : "none", d.doc?.for_page?.at ?? null,
    forPage ? (d.doc?.for_page?.live === false ? "Page not live" : "Live page for them") : demo ? "Working demo" : "None built", forPage ?? demo,
    forPage && demo ? [{ what: "Working demo", at: null, detail: demo }] : []));

  // 5 video: which take, with a play link, or none
  const finals = d.versions.filter(v => v.final), pick = finals[finals.length - 1] ?? d.versions[d.versions.length - 1] ?? null;
  const byOwner = !!d.doc?.full_take || row.oneshot?.voice === OWNER;
  if (pick || d.doc?.full_take) {
    const n = pick?.n ?? null, take = pick?.final || d.doc?.full_take ? "Final take" : "Preview render";
    const bits = [take + (n ? " " + n : ""), byOwner ? `${tenantConfig(OWNER).name?.split(" ")[0] ?? "Owner"}'s voice` : "AI voice", d.views.n ? `${d.views.n} view${d.views.n > 1 ? "s" : ""}` + (d.views.watched_s ? `, ${Math.round(d.views.watched_s)}s watched` : "") : "not viewed"];
    out.push(S("video", "Video", "done", pick?.at ?? d.doc?.full_ready_at ?? null, bits.join(", "), n ? "/api/v2/leads/" + row.id + "/versions/" + n + "/video" : null,
      d.versions.map(v => ({ what: (v.final ? "Final take " : "Render ") + v.n, at: v.at, detail: v.variant }))));
  } else out.push(S("video", "Video", "none", null, "None"));

  // 6 outreach: emails, proposals, LinkedIn: date, to whom, opened
  const sent = d.touches.filter(t => t.status === "sent"), queued = d.touches.filter(t => t.status === "queued");
  const items: PipeItem[] = [...sent.map(t => ({ what: (EMAIL_STEP[t.step ?? ""] ?? (t.channel === "linkedin" ? "LinkedIn" : t.channel === "upwork" ? "Upwork proposal" : t.channel)) + " sent", at: t.sent_at,
    detail: [t.to ? "to " + clip(who(t.to), 60) : null, t.opened_at ? "opened " + day(t.opened_at) : "not opened", t.watched_s ? Math.round(t.watched_s) + "s of video watched" : null].filter(Boolean).join(", ") }))];
  const sr = d.doc?.send_result;
  if (!sent.length && sr?.result === "sent") items.push({ what: "Email sent", at: sr.at ?? null, detail: "to " + (sr.detail ?? "contact") + ", not opened" });
  const last = items.map(i => i.at).filter(Boolean).sort().pop() ?? null;
  const nextQ = queued.filter(t => t.due_at).sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))[0] ?? null;
  const upLetter = row.kind === "upwork" && row.state?.key === "sent" && !items.length;
  if (upLetter) items.push({ what: "Upwork proposal sent", at: row.outcome?.at ?? null, detail: null });
  out.push(S("outreach", "Sent", items.length ? "done" : "pending", last ?? items[0]?.at ?? null,
    items.length ? `${items.length} sent` + (nextQ ? `; next ${EMAIL_STEP[nextQ.step ?? ""] ?? nextQ.channel} due ${day(nextQ.due_at)}` : "") : nextQ ? `Not sent yet; first due ${day(nextQ.due_at)}` : "Not sent yet", null, items));

  // 7 reply
  const rep = d.replies.filter(r => r.cls !== "ooo");
  out.push(S("reply", "Reply", rep.length ? "done" : "none", rep[0]?.at ?? null, rep.length ? clip((rep[0].cls ? rep[0].cls + ": " : "") + rep[0].text, 160) : sent.length || items.length ? "No reply yet" : "No reply",
    null, rep.map(r => ({ what: r.cls ?? "reply", at: r.at, detail: clip(r.text, 120) }))));

  // 8 call
  const calls = d.touches.filter(t => t.channel === "call"), interview = rep.find(r => r.cls === "interview");
  out.push(S("call", "Call", calls.length || interview ? "done" : "none", calls[0]?.sent_at ?? interview?.at ?? null, calls.length ? "Call " + day(calls[0].sent_at) : interview ? "Interview requested" : "No call"));
  return out;
}

/** The rows the pipeline needs that the v2 row does not carry: this lead's touches (with opened / watched), replies, one-shot doc facts, rendered versions and views. */
export async function pipelineData(ws: string, id: string, slug: string | null): Promise<PipeData> {
  return withWorkspace(ws, async tx => {
    const t = (await tx.query(`select step, channel, status, sent_at, due_at, opened_at, watched_s, details->>'to' as to_, details->>'label' as label from touches where item_id = $1 order by coalesce(sent_at, due_at), created_at`, [id])).rows;
    const r = (await tx.query(`select received_at, reply_class, sender, body from replies where item_id = $1 and coalesce(outcome, '') <> 'bounce' order by received_at`, [id])).rows;
    const j = slug ? (await tx.query(`select doc->'for_page' as for_page, doc->>'full_take' as full_take, doc->>'full_ready_at' as full_ready_at, doc->'send_result' as send_result, doc->'application_result' as application_result from oneshot_jobs where slug = $1`, [slug])).rows[0] : null;
    const v = slug ? (await tx.query(`select n, rendered_at, variant_id, mp4_uri from oneshot_versions where job_slug = $1 order by n`, [slug])).rows : [];
    const w = slug ? (await tx.query(`select count(*) filter (where e = 'view')::int as n, max(at) as last_at, max(pct) as max_pct, max(watched_s) as watched_s from video_views where slug = $1`, [slug])).rows[0] : null;
    return {
      touches: t.map((x: any) => ({ step: x.step, channel: x.channel, status: x.status, sent_at: iso(x.sent_at), due_at: iso(x.due_at), opened_at: iso(x.opened_at), watched_s: x.watched_s == null ? null : Number(x.watched_s), to: x.to_, label: x.label })),
      replies: r.map((x: any) => ({ at: iso(x.received_at)!, cls: x.reply_class, sender: x.sender, text: x.body ?? "" })),
      doc: j ? { for_page: j.for_page, full_take: j.full_take ? String(j.full_take).replace(/^"|"$/g, "") : null, full_ready_at: j.full_ready_at, send_result: j.send_result, application_result: j.application_result } : null,
      versions: v.map((x: any) => ({ n: x.n, at: iso(x.rendered_at), variant: x.variant_id, final: /\/full\.mp4$/.test(x.mp4_uri ?? "") })),
      views: { n: w?.n ?? 0, last_at: iso(w?.last_at), max_pct: w?.max_pct ?? null, watched_s: w?.watched_s == null ? null : Number(w.watched_s) },
    };
  });
}
