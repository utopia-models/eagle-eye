// A tenant's hunts and one-shots in the MAIN feed's row shapes (fleet#6125). Rows written through POST /rest/applicationEvents
// (hunt types job_post, hiring_manager, application) become the same Hunts rows the owner's own jobs lane renders: job posts and
// hiring managers are hunt rows, each application is a one-shot row with its status timeline, resume version, submit method
// and cold email as the row detail. Which workspaces use this is the tenant config (tenants/<slug>.json has roles), never code.
import type { Tx } from "./db.ts";
import { tenantConfig, STEPS, type Tenant } from "./tenant.ts";

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
export const isTenant = (slug: string) => tenantConfig(slug).roles.length > 0;
const LABEL: Record<string, string> = { found: "Lead", applied: "Applied", emailed: "Emailed", replied: "Replied", screen: "Screen", technical: "Technical", offer: "Offered", rejected: "Rejected" };
const SHOWN = ["applied", "emailed", "replied", "screen", "technical"];   // always on the row's timeline; offer / rejected join once reached
const KIND: Record<string, string> = { referral_ask: "Referral ask", connect: "LinkedIn connect", dm: "LinkedIn DM", cold_email: "Cold email", dm_followup: "LinkedIn follow-up", email_followup: "Email follow-up" };
const CHAN: Record<string, string> = { linkedin: "LinkedIn", email: "Email", sms: "Text", other: "Other" };
const short = (s: string, n = 140) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const resumeOf = (cfg: Tenant, v?: string | null) => v ? { id: v, name: cfg.resumes?.[v]?.name ?? v, url: cfg.resumes?.[v]?.url ?? null } : null;

export async function tenantFeed(tx: Tx, slug: string) {
  const cfg = tenantConfig(slug);
  const rows = (await tx.query(`select i.id, i.job_id, i.lead_source, i.target, i.signal, i.signal_at, i.found_at, i.stage, i.reply_status, i.details, i.backend_agent
    from leads i where i.deleted_at is null and i.lead_source in ('job_post','hiring_manager','application') order by i.signal_at desc, i.id desc limit 3000`)).rows;
  // every outreach and inbound row tied to a JOB ID: one timeline per job (referral ask, LinkedIn connect/DM, cold email, replies)
  const outs = (await tx.query(`select o.job_id, o.kind, o.channel, o.status, o.message, o.subject, o.sent_at, o.due_at, o.created_at, o.note, p.full_name from outreach o left join people p on p.id = o.person_id`)).rows;
  const ins = (await tx.query(`select i.job_id, i.channel, i.status, i.body, i.received_at, coalesce(p.full_name, i.sender) as who from inbound i left join people p on p.id = i.person_id where i.job_id is not null`)).rows;
  const activity = (jobId: string | null) => !jobId ? [] : [
    ...outs.filter(o => o.job_id === jobId).map(o => ({ at: o.sent_at ?? o.due_at ?? o.created_at, label: `${KIND[o.kind] ?? o.kind} · ${CHAN[o.channel] ?? o.channel}`,
      value: [o.full_name, o.status + (o.status === "skipped" && o.note ? ` (${o.note})` : ""), o.message && o.channel !== "email" ? short(o.message) : o.subject].filter(Boolean).join(" · ") })),
    ...ins.filter(i => i.job_id === jobId).map(i => ({ at: i.received_at, label: `Reply · ${CHAN[i.channel] ?? i.channel}`, value: [i.who, i.status !== "new" ? i.status : null, short(i.body)].filter(Boolean).join(" · ") })),
  ].sort((a, b) => (new Date(a.at).getTime() - new Date(b.at).getTime()));
  const posts: any[] = [], apps: any[] = [], timelines: Record<string, any> = {};
  for (const r of rows) {
    const d = r.details ?? {}, loc = d.location ?? null;
    if (r.lead_source === "application") {
      const tl: any[] = d.timeline ?? [], at = (k: string) => iso(tl.find(x => x.step === k)?.at);
      const far = tl.map(x => STEPS.indexOf(x.step)).reduce((m, i) => Math.max(m, i), -1);
      const status = LABEL[STEPS[far]] ?? "Found", res = resumeOf(cfg, d.resume_version), hm = d.hiring_manager, ce = d.cold_email;
      // the video linked to this application: only what the row's own facts say (vsl_url / vsl_name / vsl_sent), never a guess
      const vurl: string | null = d.vsl_url ?? null, vslLinked = !!(vurl || d.vsl_sent);
      const vslObj = vslLinked ? { file: d.vsl_name ?? (vurl ? decodeURIComponent(vurl.split("?")[0].split("/").pop() ?? "") : null), url: vurl, sent_at: at("applied") ?? at("emailed") ?? null, auto_intro: false, linked: true } : null;
      // the owner 11-29: the timeline starts at POSTED (the job's own posted_at from the ATS/JobSpy hunt row), then Found; unknown stays visible
      const postedAt = iso(d.posted_at ?? d.job_posted_at ?? tl.find(x => x.step === "posted")?.at);
      const lead = [{ key: "posted", label: "Posted", at: postedAt, state: postedAt ? "done" : "unknown" }, { key: "found", label: "Lead", at: iso(r.found_at), state: r.found_at ? "done" : "pending" }];
      const steps = ([...lead, ...SHOWN, ...["offer", "rejected"].filter(k => at(k))] as any[]).map(k => typeof k !== "string" ? k : ({ key: k, label: LABEL[k], at: at(k), state: at(k) ? "done" : "pending" }));
      const replies = tl.filter(x => ["replied", "screen", "technical", "offer"].includes(x.step)).length;
      apps.push({ item_id: r.id, ts: iso(r.signal_at), co: r.target, role: d.role, type: "application", board: d.board ?? null, level: null, location: loc, url: d.job_url ?? null, logo: null,
        oneshot: { kind: "letter", label: [status, res?.id].filter(Boolean).join(" · "), ok: far >= 1 },
        chips: [r.job_id && ["job id", r.job_id], d.track && ["track", d.track], res && ["resume", res.id], d.method && ["submitted via", d.method === "cursor" ? "cursor fallback" : "bot"], d.email_arm && ["email arm", d.email_arm]].filter(Boolean),
        vsl: vslLinked ? (d.vsl_sent ? "sent" : "recorded") : null, status, replies, one_shot_system: null });
      const prop = (k: string, v: string | null | undefined, href?: string | null) => v ? [k, v, href ?? null] : null;
      timelines[r.id] = { primary: { kind: "Applied", at: at("applied") ?? iso(r.found_at) }, found_at: iso(r.found_at), posted_at: postedAt, steps, track: steps, vsl: vslObj,
        cards: [
          { key: "application", icon: "job", title: "Application", props: [prop("Job ID", r.job_id), prop("Company", r.target), prop("Role", d.role), prop("Track", d.track), prop("Board", d.board), prop("Location", loc), prop("Salary", d.salary),
            prop("Resume version", res?.name, res?.url), prop("Submitted via", d.method ? (d.method === "cursor" ? "Cursor fallback" : "Bot") : null), prop("Job post", d.job_url ? "Open" : null, d.job_url)].filter(Boolean) },
          ...(activity(r.job_id).length ? [{ key: "outreach", icon: "send", title: "Activity and replies", props: activity(r.job_id).map(a => [`${iso(a.at)?.slice(0, 16).replace("T", " ")} · ${a.label}`, a.value, null]) }] : []),
          ...(hm || ce ? [{ key: "email", icon: "mail", title: "Cold email", props: [prop("To", hm ? [hm.name, hm.title].filter(Boolean).join(", ") : null), prop("Address", hm?.email ? `${hm.email}${hm.email_status ? " (" + hm.email_status + ")" : ""}` : null),
            prop("Verified by", hm?.verified_by), prop("A/B arm", d.email_arm), prop("Subject", ce?.subject), prop("Sent", ce?.sent_at ? iso(ce.sent_at) : null)].filter(Boolean), body: ce?.body ?? null }] : []),
        ] };
    } else {
      const mgr = r.lead_source === "hiring_manager", hm = d.hiring_manager;
      posts.push({ post: true, item_id: r.id, co: r.target, what: d.role ?? r.signal, link: d.job_url ?? null, board: d.board ?? null, level: mgr ? "Hiring manager" : null, location: loc,
        ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at), kind: "post", status: "Found", src: d.board ?? "tenant feed", agent: r.backend_agent, front: null, live: true,
        chips: [d.job_id && ["job id", d.job_id], d.track && ["track", d.track], d.salary && ["salary", d.salary], !mgr && d.method && ["apply via", d.method === "cursor" ? "cursor fallback" : "bot"], mgr && hm?.name && ["manager", [hm.name, hm.title].filter(Boolean).join(", ")], mgr && hm?.email_status && ["email", hm.email_status]].filter(Boolean),
        oneshot: null, one_shot_system: null, job_tag: null });
      const steps = [{ key: "posted", label: "Posted", at: iso(r.signal_at), state: "done" }, { key: "found", label: "Lead", at: iso(r.found_at), state: "done" }];
      timelines[r.id] = { primary: { kind: "Posted", at: iso(r.signal_at) }, found_at: iso(r.found_at), steps, track: steps, cards: [] };
    }
  }
  return { posts, apps, timelines, weekly: weeklyUpdate(cfg, rows) };
}

/** The weekly update shown above the tenant's Hunts: this week's date range, job-search numbers (this week and all time), and the
 *  "built" / "next" lists from tenants/<slug>.json `weekly`. Weeks run Monday to Sunday, UTC. Numbers are counted from the rows, never typed. */
export function weeklyUpdate(cfg: Tenant, rows: any[], now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86400000), end = new Date(start.getTime() + 6 * 86400000);
  const inWeek = (t: any) => { const x = t ? new Date(t).getTime() : NaN; return x >= start.getTime() && x < start.getTime() + 7 * 86400000; };
  const count = (pred: (t: any) => boolean) => {
    let week = 0, total = 0;
    for (const r of rows) for (const at of pred(r)) { total++; if (inWeek(at)) week++; }
    return { week, total };
  };
  const steps = (r: any, ...k: string[]) => r.lead_source === "application" ? ((r.details?.timeline ?? []) as any[]).filter(x => k.includes(x.step)).map(x => x.at) : [];
  const numbers = [
    { key: "found", label: "Jobs found", ...count(r => r.lead_source === "job_post" ? [r.found_at] : []) },
    { key: "managers", label: "Hiring managers found", ...count(r => r.lead_source === "hiring_manager" ? [r.found_at] : []) },
    { key: "applied", label: "Applications sent", ...count(r => steps(r, "applied").slice(0, 1)) },
    { key: "emailed", label: "Cold emails sent", ...count(r => steps(r, "emailed").slice(0, 1)) },
    { key: "replied", label: "Replies", ...count(r => steps(r, "replied").slice(0, 1)) },
    { key: "interviews", label: "Screens and interviews", ...count(r => steps(r, "screen", "technical").slice(0, 1)) },
    { key: "offers", label: "Offers", ...count(r => steps(r, "offer").slice(0, 1)) },
  ];
  const w = cfg.weekly ?? {};
  return { week_start: start.toISOString().slice(0, 10), week_end: end.toISOString().slice(0, 10), title: `Week of ${start.toISOString().slice(0, 10)}`,
    built: w.built ?? [], next: w.next ?? [], numbers };
}
