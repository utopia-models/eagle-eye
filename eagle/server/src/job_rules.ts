// Job-board rules a workspace sets and can SEE (the owner 12-16, Feature #16206): the filters.yaml keys (role, company_size, location, salary_floor, stack, remote),
// the company classes it never wants, and the resume it links from Google Drive. ONE source of truth per workspace: workspace_settings key `job_rules`
// (RLS, GET/PUT/POST /api/workspace/job-rules). The owner workspace with nothing saved shows oneshot/founder/filters/job_filters.yaml as it is on disk, so what
// the owner sees is what the pipeline reads today; once he saves, `pipeline` says exactly which rules still differ from the yaml the pipeline reads.
// Counts are measured over the workspace's own job-board leads (never invented); a lead that lacks the field a rule reads counts as "unknown".
// Same semantics as oneshot/founder/lead_filters.py refusal(): role/location on the title/location words, salary on the top of a stated range, stack on title + text.
// Prior art: Gmail filters / LinkedIn job alerts | https://support.google.com/mail/answer/6579 | copy
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Context, Hono } from "hono";
import { withWorkspace, HttpError } from "./db.ts";
import { readWorkspace, need } from "./app.ts";
import { slugOf } from "./tenant.ts";
import { OWNER } from "./owner.ts";
import { settingsOf, put } from "./product.ts";
import { extractProfile, ENGINEERING_ROLES, SKILL_WORDS, LOCATION_WORDS, type Profile } from "./profile.ts";
import { parseResume } from "./product_extra.ts";

const NAMES = ["role", "company_size", "location", "salary_floor", "stack", "remote"] as const;
export type FilterName = (typeof NAMES)[number];
export type Filters = {
  role: { enabled: boolean; any_of: string[] }; company_size: { enabled: boolean; max_people: number }; location: { enabled: boolean; any_of: string[] };
  salary_floor: { enabled: boolean; usd_per_year: number }; stack: { enabled: boolean; any_of: string[] }; remote: { enabled: boolean; remote_only: boolean };
};
export type Rules = { filters: Filters; excluded_classes: string[] };

/** What each filter does, in the words the Settings card shows. */
export const FILTER_TEXT: Record<FilterName, { label: string; does: string }> = {
  role: { label: "Role words", does: "Keep a job only if its title has one of these words." },
  company_size: { label: "Company size", does: "Keep a job only if the company has at most this many people." },
  location: { label: "Location", does: "Keep a job only if its location names one of these places." },
  salary_floor: { label: "Salary floor", does: "Drop a job whose stated pay tops out below this yearly amount. No pay stated: kept." },
  stack: { label: "Tech stack", does: "Keep a job only if its text names one of these tools." },
  remote: { label: "Remote only", does: "Keep a job only if it says fully remote." },
};

/** The company types a workspace can refuse (the owner 12-16: block big tech, large defense and clearance contractors, staffing and job-board firms; every other company allowed). */
export const CLASSES: Record<string, { label: string; does: string; names: RegExp | null; text: RegExp | null }> = {
  big_tech: { label: "Big tech", does: "Skip Google, Amazon, Apple, Meta, Microsoft and the other very large tech companies.",
    names: /^(google|alphabet|amazon|aws|apple|meta|facebook|microsoft|netflix|oracle|salesforce|ibm|intel|nvidia|adobe|cisco|uber|tesla|spacex|openai|anthropic|tiktok|bytedance|linkedin|youtube|paypal|ebay|vmware|dell|hp|sap)\b/i, text: null },
  defense_clearance: { label: "Large defense and clearance contractors", does: "Skip Lockheed, Raytheon, Northrop and similar contractors, and any job that needs a security clearance.",
    names: /^(lockheed|raytheon|rtx|northrop|general dynamics|l3harris|bae systems|leidos|saic|booz allen|caci|boeing|huntington ingalls|parsons|peraton|mantech|leonardo|thales)/i,
    text: /\b(ts\/sci|top secret|secret clearance|security clearance|active clearance|dod clearance|polygraph|public trust clearance)\b/i },
  staffing: { label: "Staffing and job-board firms", does: "Skip recruiters, staffing agencies and job-board companies that post on behalf of someone else.",
    names: /(staffing|recruit|talent (solutions|partners|acquisition)|headhunt|manpower|randstad|adecco|robert half|teksystems|insight global|kforce|apex systems|hays\b|jobot|toptal|upwork|fiverr|indeed|ziprecruiter|glassdoor)/i,
    text: /\b(our client|on behalf of our client|staffing agency|recruitment agency)\b/i },
};
const DEFAULT_CLASSES = Object.keys(CLASSES);

/** The product default: every filter off but remote (the pipeline's own shipped file), all three company classes refused. */
export const defaultRules = (): Rules => ({
  filters: { role: { enabled: false, any_of: [] }, company_size: { enabled: false, max_people: 500 }, location: { enabled: false, any_of: [] },
    salary_floor: { enabled: false, usd_per_year: 0 }, stack: { enabled: false, any_of: [] }, remote: { enabled: true, remote_only: true } },
  excluded_classes: [...DEFAULT_CLASSES],
});

// ---- the yaml the pipeline reads (read only; this module never edits it)
export const YAML_PATH = process.env.EAGLE_JOB_FILTERS_YAML || fileURLToPath(new URL("../../../oneshot/founder/filters/job_filters.yaml", import.meta.url));
const scalar = (v: string): unknown => {
  const t = v.trim();
  if (t === "true") return true; if (t === "false") return false;
  if (/^-?\d+$/.test(t)) return Number(t);
  if (t.startsWith("[")) { try { return JSON.parse(t); } catch { return []; } }
  return t.replace(/^["']|["']$/g, "");
};
const stripComment = (l: string) => { let q = ""; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === q) q = ""; } else if (ch === '"' || ch === "'") q = ch; else if (ch === "#" && (i === 0 || /\s/.test(l[i - 1]))) return l.slice(0, i); } return l; };
/** The two-level `filters:` block of job_filters.yaml (the one shape that file has). null when it cannot be read. */
export function parseFiltersYaml(text: string): Partial<Filters> | null {
  const out: Record<string, Record<string, unknown>> = {}; let inFilters = false, cur = "";
  for (const raw of text.split("\n")) {
    const l = stripComment(raw).replace(/\s+$/, ""); if (!l.trim()) continue;
    if (/^filters:\s*$/.test(l)) { inFilters = true; continue; }
    if (!inFilters) continue;
    const top = /^ {2}([a-z_]+):\s*$/.exec(l); if (top) { cur = top[1]; out[cur] = {}; continue; }
    const kv = /^ {4}([a-z_]+):\s*(.*)$/.exec(l); if (kv && cur) out[cur][kv[1]] = scalar(kv[2]);
  }
  return Object.keys(out).length ? (out as any) : null;
}
export function readYaml(path = YAML_PATH): Filters | null {
  try {
    const y = parseFiltersYaml(readFileSync(path, "utf8")); if (!y) return null;
    return sanitizeFilters(y as any, false);
  } catch { return null; }
}

// ---- validation: a bad value is a 400 naming the field, never silently dropped
const words = (v: unknown, field: string): string[] => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, `${field}: a list of words is needed`);
  const out: string[] = [];
  for (const x of v) {
    const s = String(x ?? "").replace(/\s+/g, " ").trim();
    if (!s) continue;
    if (s.length > 60 || /[\u0000-\u001f<>]/.test(s)) throw new HttpError(400, `${field}: "${s.slice(0, 20)}" is not a plain word or phrase of up to 60 characters`);
    if (!out.some(o => o.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  if (out.length > 40) throw new HttpError(400, `${field}: at most 40 entries`);
  return out;
};
const int = (v: unknown, field: string, min: number, max: number, dflt: number): number => {
  if (v == null || v === "") return dflt;
  const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${field}: a whole number from ${min} to ${max}`);
  return n;
};
export function sanitizeFilters(f: any, strict = true): Filters {
  const d = defaultRules().filters, src = f && typeof f === "object" ? f : {};
  const on = (k: FilterName) => src[k]?.enabled === undefined ? d[k].enabled : src[k].enabled === true;
  if (strict) for (const k of Object.keys(src)) if (!(NAMES as readonly string[]).includes(k)) throw new HttpError(400, `filters.${k}: unknown filter (known: ${NAMES.join(", ")})`);
  return {
    role: { enabled: on("role"), any_of: words(src.role?.any_of, "role") }, location: { enabled: on("location"), any_of: words(src.location?.any_of, "location") },
    stack: { enabled: on("stack"), any_of: words(src.stack?.any_of, "stack") },
    company_size: { enabled: on("company_size"), max_people: int(src.company_size?.max_people, "company_size", 1, 1_000_000, d.company_size.max_people) },
    salary_floor: { enabled: on("salary_floor"), usd_per_year: int(src.salary_floor?.usd_per_year, "salary_floor", 0, 5_000_000, 0) },
    remote: { enabled: on("remote"), remote_only: src.remote?.remote_only === undefined ? true : src.remote.remote_only === true },
  };
}
export function sanitizeClasses(v: unknown): string[] {
  if (v == null) return [...DEFAULT_CLASSES];
  if (!Array.isArray(v)) throw new HttpError(400, "excluded_classes: a list is needed");
  const bad = v.find(x => !(x in CLASSES)); if (bad !== undefined) throw new HttpError(400, `excluded_classes: ${String(bad).slice(0, 30)} is not one of ${DEFAULT_CLASSES.join(", ")}`);
  return DEFAULT_CLASSES.filter(k => v.includes(k));
}

/** The rules a workspace has right now and where they came from: saved, the owner's yaml as it is on disk, or the product default. */
export async function rulesOf(ws: string, settings?: Record<string, any>): Promise<{ rules: Rules; source: "saved" | "yaml" | "default"; updated_at: string | null }> {
  const s = settings ?? await settingsOf(ws), saved = s.job_rules;
  if (saved?.filters) return { rules: { filters: sanitizeFilters(saved.filters, false), excluded_classes: sanitizeClasses(saved.excluded_classes) }, source: "saved", updated_at: saved.updated_at ?? null };
  if ((await slugOf(ws)) === OWNER) { const y = readYaml(); if (y) return { rules: { filters: y, excluded_classes: [...DEFAULT_CLASSES] }, source: "yaml", updated_at: null }; }
  return { rules: defaultRules(), source: "default", updated_at: null };
}

/** The yaml text of one rule set (the shape of job_filters.yaml), so a saved setting can be diffed against or pasted into the file the pipeline reads. */
export function renderYaml(f: Filters): string {
  const list = (a: string[]) => JSON.stringify(a);
  return ["filters:", ...NAMES.flatMap(k => {
    const v: any = f[k]; return [`  ${k}:`, `    enabled: ${v.enabled}`, ...(k === "company_size" ? [`    max_people: ${v.max_people}`] : k === "salary_floor" ? [`    usd_per_year: ${v.usd_per_year}`] : k === "remote" ? [`    remote_only: ${v.remote_only}`] : [`    any_of: ${list(v.any_of)}`])];
  })].join("\n") + "\n";
}
/** The rules that differ between the setting and the yaml the pipeline reads: [] = the pipeline already does what the setting says. */
export function drift(f: Filters, y: Filters | null): string[] | null {
  if (!y) return null;
  return NAMES.filter(k => JSON.stringify(f[k]) !== JSON.stringify(y[k]));
}

// ---- evaluating a lead against the rules
export type Lead = { found_at?: any; signal_at?: any; app?: any; id: string; company: string; title: string; location: string; text: string; comp: string; fitReason: string; rejectReason: string; board: string; anywhere: boolean | null; ruleChecks?: any[] | null; modelSuggestion?: any | null };
export type State = "pass" | "fail" | "unknown";
export type Check = { rule: string; label: string; state: State; detail: string; source: string };

const has = (list: string[], text: string) => list.find(w => new RegExp("(^|[^a-z0-9+#.])" + w.replace(/[.+*?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9+#]|$)", "i").test(text));
const SALARY = /\$\s?(\d{2,3})(?:,(\d{3})|\s?[kK])/g;
export const salaryTop = (t: string): number | null => { const v = [...(t || "").matchAll(SALARY)].map(m => Number(m[1]) * 1000); return v.length ? Math.max(...v) : null; };

/** One filter against one lead, ignoring whether the filter is switched on (the card shows what it WOULD do). */
export function checkFilter(name: FilterName, f: Filters, l: Lead): Check {
  const label = FILTER_TEXT[name].label, mk = (state: State, detail: string, source: string): Check => ({ rule: name, label, state, detail, source });
  switch (name) {
    case "role": {
      if (!f.role.any_of.length) return mk("unknown", "no role words set", "your rules");
      if (!l.title) return mk("unknown", "the posting has no title", "title tried: lead row");
      const w = has(f.role.any_of, l.title); return w ? mk("pass", `title has "${w}"`, "title") : mk("fail", `title "${l.title.slice(0, 60)}" has none of the role words`, "title");
    }
    case "location": {
      if (!f.location.any_of.length) return mk("unknown", "no places set", "your rules");
      if (!l.location) return mk("unknown", "the posting names no location", "location tried: posting location label");
      const w = has(f.location.any_of, l.location); return w ? mk("pass", `location "${l.location.slice(0, 50)}" names "${w}"`, "posting location") : mk("fail", `location "${l.location.slice(0, 50)}" names none of your places`, "posting location");
    }
    case "stack": {
      if (!f.stack.any_of.length) return mk("unknown", "no tools set", "your rules");
      if (!l.text) return mk("unknown", "the posting text was not stored", "posting text tried: lead description");
      const w = has(f.stack.any_of, `${l.title} ${l.text}`); return w ? mk("pass", `the posting names "${w}"`, "title and posting text") : mk("fail", "the posting names none of your tools", "title and posting text");
    }
    case "salary_floor": {
      if (!f.salary_floor.usd_per_year) return mk("unknown", "no amount set", "your rules");
      const top = salaryTop(`${l.comp} ${l.text}`);
      if (top == null) return mk("pass", "no pay stated: kept", "posting pay line and text");
      return top >= f.salary_floor.usd_per_year ? mk("pass", `pay tops out at $${top.toLocaleString("en-US")}`, "posting pay") : mk("fail", `pay tops out at $${top.toLocaleString("en-US")}, under the floor`, "posting pay");
    }
    case "remote": {
      const loc = l.location;
      if (/\b(hybrid|on-?site|in[- ]office)\b/i.test(`${loc} ${l.title}`)) return mk("fail", "the posting says hybrid or on-site", "location label and title");
      if (l.anywhere === true || /\b(remote|worldwide|anywhere)\b/i.test(`${loc} ${l.title}`)) return mk("pass", "the posting says remote", loc ? "location label" : "title");
      return mk("unknown", "the posting does not say remote or on-site", "location label and title tried");
    }
    case "company_size": {
      if (/size confirmed small|small team|under \d+ (people|employees)/i.test(l.fitReason)) return mk("pass", "the intake step confirmed a small company", "intake note on the lead");
      if (/\b(too large|large company|over \d+ (people|employees)|public company)\b/i.test(`${l.fitReason} ${l.rejectReason}`)) return mk("fail", "the intake step found a large company", "intake note on the lead");
      return mk("unknown", "no head count on this lead", "head count tried: intake note, company record");
    }
  }
}
/** The company class a lead's company falls in, or null. A name match is checked on the company name; a text match on the posting. */
export function classOf(l: Lead, classes = DEFAULT_CLASSES): { key: string; why: string } | null {
  for (const k of classes) {
    const c = CLASSES[k]; if (!c) continue;
    if (c.names && c.names.test(l.company.trim())) return { key: k, why: `company name "${l.company.slice(0, 40)}" is on the ${c.label.toLowerCase()} list` };
    if (c.text && c.text.test(l.text) ) return { key: k, why: `the posting says "${(c.text.exec(l.text) ?? [""])[0]}"` };
  }
  return null;
}

const LEAD_COLS = `select id, target, signal, coalesce(details->>'location', details->>'loc', '') loc, left(coalesce(details->>'desc', details->>'description', ''), 5000) txt, coalesce(details->>'comp','') comp,
  coalesce(details->>'fit_reason', details->>'reason', '') fr, coalesce(details->>'reject_reason','') rr, coalesce(details->>'board', details->>'src', '') board, details->>'anywhere' anywhere, details->'rule_checks' rc, details->'model_suggestion' ms, found_at, signal_at, details->'application' app
  from leads where deleted_at is null`;
const JOB_BOARD = ` and lead_source in ('cold_apps','founder') and (details->>'kind' = 'post' or details ? 'feed' or details ? 'import')`;   // fleet#17273: rows from POST /api/v2/leads/import are job posts on hand too
const toLead = (r: any): Lead => ({ found_at: r.found_at, signal_at: r.signal_at, app: r.app, id: r.id, company: r.target ?? "", title: r.signal ?? "", location: r.loc, text: r.txt, comp: r.comp, fitReason: r.fr, rejectReason: r.rr, board: r.board, anywhere: r.anywhere == null ? null : r.anywhere === "true", ruleChecks: Array.isArray(r.rc) ? r.rc : null, modelSuggestion: r.ms ?? null });

let CACHE: { ws: string; at: number; rows: Lead[] } | null = null;
async function jobLeads(ws: string): Promise<Lead[]> {
  if (CACHE && CACHE.ws === ws && Date.now() - CACHE.at < 30_000) return CACHE.rows;
  const rows = (await withWorkspace(ws, async tx => (await tx.query(`${LEAD_COLS}${JOB_BOARD} order by signal_at desc nulls last, id desc limit 6000`)).rows)).map(toLead);
  CACHE = { ws, at: Date.now(), rows };
  return rows;
}
export const clearLeadCache = () => { CACHE = null; };

export type Counts = { total: number; filters: Record<string, { include: number; exclude: number; unknown: number }>; classes: Record<string, number>; kept: number };
/** What the rules do to the leads on hand: per filter (as if switched on), per class, and how many pass every rule that is switched on. */
export function countLeads(rules: Rules, leads: Lead[]): Counts {
  const filters: Counts["filters"] = Object.fromEntries(NAMES.map(n => [n, { include: 0, exclude: 0, unknown: 0 }]));
  const classes: Counts["classes"] = Object.fromEntries(DEFAULT_CLASSES.map(k => [k, 0]));
  let kept = 0;
  for (const l of leads) {
    let out = false;
    for (const n of NAMES) { const c = checkFilter(n, rules.filters, l), b = filters[n]; b[c.state === "pass" ? "include" : c.state === "fail" ? "exclude" : "unknown"]++; if (rules.filters[n].enabled && c.state === "fail" && !(n === "remote" && !rules.filters.remote.remote_only)) out = true; }
    for (const k of DEFAULT_CLASSES) { if (classOf(l, [k])) { classes[k]++; if (rules.excluded_classes.includes(k)) out = true; } }
    if (!out) kept++;
  }
  return { total: leads.length, filters, classes, kept };
}

const iso = (v: any) => v ? new Date(v).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const secs = (a: any, b: any) => a && b ? Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 1000)) : null;
/** How fast: posted -> found -> applied, from the lead row and its application record. A missing stamp is null and the page says unknown with the source tried. */
export function timingOf(l: Lead) {
  const a = l.app && typeof l.app === "object" ? l.app : null, applied = a?.submitted === true || a?.state === "submitted" ? a?.submitted_at ?? null : null;
  return { posted_at: iso(l.signal_at), found_at: iso(l.found_at), prepared_at: a?.prepared_at ?? null, applied_at: applied, found_to_applied_s: secs(l.found_at, applied), posted_to_applied_s: secs(l.signal_at, applied),
    under_sla: a?.under_sla ?? null, applied_state: a ? `${a.state ?? "unknown"}${a.status ? " / " + a.status : ""}` : null, why_applied: a ? [a.twin_reason, a.resume_variant ? `resume: ${a.resume_variant}` : null].filter(Boolean).join("; ") || null : null,
    source: "lead row (found, posted) and its application record (applications.db)" };
}

/** "Why this lead": every rule the lead was checked against, the intake's own verdict, and the company facts with where each came from. */
export function whyLead(rules: Rules, l: Lead, company: { domain: string | null; linkedin: string | null } | null) {
  const checks = NAMES.map(n => ({ ...checkFilter(n, rules.filters, l), enabled: rules.filters[n].enabled }));
  const cls = classOf(l);
  const classChecks = DEFAULT_CLASSES.map(k => { const hit = classOf(l, [k]); return { rule: `class:${k}`, label: CLASSES[k].label, enabled: rules.excluded_classes.includes(k), state: (hit ? "fail" : "pass") as State, detail: hit ? hit.why : "not on this list", source: "company name and posting text" }; });
  const failed = [...checks, ...classChecks].filter(c => c.enabled && c.state === "fail");
  const facts = [
    { k: "Company", v: l.company || null, source: l.company ? "lead row" : "lead row tried, no company name" },
    { k: "Board", v: l.board || null, source: l.board ? "the board that posted it" : "board tried: lead source field" },
    { k: "Location", v: l.location || null, source: l.location ? "posting location label" : "location tried: posting label" },
    { k: "Pay", v: l.comp || null, source: l.comp ? "posting pay line" : "pay tried: pay line, posting text" },
    { k: "Website", v: company?.domain || null, source: company?.domain ? "company record" : "website tried: company record, none stored" },
    { k: "LinkedIn", v: company?.linkedin || null, source: company?.linkedin ? "company record" : "LinkedIn tried: company record, none stored" },
    { k: "Company size", v: checkFilter("company_size", rules.filters, l).state === "pass" ? "small (confirmed at intake)" : checkFilter("company_size", rules.filters, l).state === "fail" ? "large (found at intake)" : null, source: "intake note on the lead; head count tried: company record, none stored" },
  ];
  // #16384: what the intake pipeline itself decided, rule by rule (pass / fail / unknown with the reason), and the optional model suggestion; null for a lead stored before the pipeline recorded it
  const intake_rules = l.ruleChecks ? { checks: l.ruleChecks, model_suggestion: l.modelSuggestion ?? null, source: "intake pipeline: details.rule_checks on the lead row" } : null;
  return { lead: { id: l.id, title: l.title, company: l.company }, intake_rules, intake: l.fitReason || l.rejectReason || null, intake_source: l.fitReason ? "intake note: why it fit" : l.rejectReason ? "intake note: why it was dropped" : "intake note tried: none on this lead",
    timing: timingOf(l), checks: [...checks, ...classChecks], facts, verdict: failed.length ? { ok: false, text: `Your rules would skip it: ${failed.map(c => c.label).join(", ")}` } : { ok: true, text: "It passes every rule that is switched on." }, class: cls?.key ?? null };
}

// ---- the resume link: Google Drive file or Doc, shared "anyone with the link"
const ID = /^[A-Za-z0-9_-]{10,100}$/;
export function parseDriveLink(raw: string): { id: string; kind: "file" | "doc" } | null {
  const s = String(raw ?? "").trim();
  if (ID.test(s)) return { id: s, kind: "file" };
  let u: URL; try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const m = /\/d\/([A-Za-z0-9_-]{10,100})/.exec(u.pathname);
  if (u.hostname === "docs.google.com" && /^\/document\/d\//.test(u.pathname) && m) return { id: m[1], kind: "doc" };
  if (u.hostname === "drive.google.com") { const id = m?.[1] ?? u.searchParams.get("id"); if (id && ID.test(id)) return { id, kind: "file" }; }
  return null;
}
const fileName = (cd: string | null): string | null => {
  if (!cd) return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd); if (star) { try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, "")).slice(0, 200); } catch { /* fall through */ } }
  const plain = /filename="?([^";]+)"?/i.exec(cd); return plain ? plain[1].slice(0, 200) : null;
};
export type ResumeLink = { file_id: string; kind: "file" | "doc"; link: string; name: string | null; read_at: string | null; state: "ok" | "unreadable"; why: string | null; source_tried: string; chars: number; found: { roles: string[]; skills: string[]; locations: string[] } };
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
/** Download the shared file (no Google sign-in is needed or used), read its text, and say plainly when it could not be read. Never throws for a Drive-side problem. */
export async function readDriveResume(link: string, fetcher: Fetcher = fetch as any): Promise<{ resume: ResumeLink; text: string }> {
  const p = parseDriveLink(link); if (!p) throw new HttpError(400, "paste a Google Drive link (drive.google.com/file/d/... or docs.google.com/document/d/...)");
  const url = p.kind === "doc" ? `https://docs.google.com/document/d/${p.id}/export?format=txt` : `https://drive.google.com/uc?export=download&id=${p.id}`;
  const base: ResumeLink = { file_id: p.id, kind: p.kind, link: `https://${p.kind === "doc" ? "docs" : "drive"}.google.com/${p.kind === "doc" ? "document" : "file"}/d/${p.id}`, name: null, read_at: new Date().toISOString(), state: "unreadable", why: null, source_tried: `public download of the shared ${p.kind === "doc" ? "Google Doc as text" : "Drive file"}`, chars: 0, found: { roles: [], skills: [], locations: [] } };
  const bad = (why: string) => ({ resume: { ...base, why }, text: "" });
  let r: Response;
  try { r = await fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "EagleEye/1.0 (+https://eagleeye.sh; resume link)" } }); }
  catch { return bad("Google did not answer in time. Try again in a minute."); }
  let host = ""; try { host = new URL(r.url || url).hostname; } catch { /* keep empty */ }
  if (host && !/(^|\.)(google\.com|googleusercontent\.com)$/.test(host)) return bad("Google sent the request somewhere else, so it was not followed.");
  if (host === "accounts.google.com" || r.status === 401 || r.status === 403 || r.status === 404) return bad("The file is not shared by link. In Drive choose Share, then General access, then Anyone with the link (Viewer).");
  if (!r.ok) return bad(`Google answered ${r.status}.`);
  const type = r.headers.get("content-type") || "", name = fileName(r.headers.get("content-disposition"));
  if (/text\/html/i.test(type) && p.kind === "file") return bad("Drive answered with a web page, not the file. Share it with Anyone with the link, or use a PDF or text file under 25 MB.");
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 5_000_000) return bad("The file is over 5 MB. Link a PDF or Doc of a normal resume.");
  const isPdf = /pdf/i.test(type) || /\.pdf$/i.test(name ?? "") || new TextDecoder("latin1").decode(buf.slice(0, 5)) === "%PDF-";
  let text = "";
  try { text = await parseResume(buf, isPdf ? "application/pdf" : "text/plain"); } catch { return { resume: { ...base, name, why: "The file could not be read as text. Link a PDF or Google Doc." }, text: "" }; }
  text = text.slice(0, 60_000);
  if (text.trim().length < 80) return { resume: { ...base, name, why: "The file has almost no readable text (a scan or image?). Link a PDF with real text or a Google Doc." }, text: "" };
  const pr = extractProfile(text, "resume");
  return { resume: { ...base, name, state: "ok", why: null, chars: text.length, found: { roles: pr.roles, skills: pr.skills, locations: pr.locations } }, text };
}

// ---- the routes
const body = async (c: Context) => ((await c.req.json().catch(() => ({}))) as any) ?? {};
async function view(ws: string) {
  const s = await settingsOf(ws), { rules, source, updated_at } = await rulesOf(ws, s);
  const prof: Partial<Profile> = s.profile ?? {};
  const counts = countLeads(rules, await jobLeads(ws));
  const owner = (await slugOf(ws)) === OWNER, y = owner ? readYaml() : null, dr = owner ? drift(rules.filters, y) : null;
  return {
    rules, source, updated_at, counts, resume: s.resume_link ?? null,
    model_gate: { enabled: s.job_rules?.model_gate?.enabled === true, default: false },
    text: { filters: FILTER_TEXT, classes: Object.fromEntries(DEFAULT_CLASSES.map(k => [k, { label: CLASSES[k].label, does: CLASSES[k].does }])) },
    always_on: [{ label: "Software and AI engineering roles only", does: "Built in. A job whose title is not software, ML, data or platform engineering is never kept." }, { label: "Direct employers", does: "Built in. Postings from staffing agencies are dropped before your rules run." }],
    profile: { roles: prof.roles ?? [], skills: prof.skills ?? [], locations: prof.locations ?? [], remoteOnly: !!prof.remoteOnly, source: prof.source ?? null },
    suggest: { roles: ENGINEERING_ROLES, skills: SKILL_WORDS, locations: LOCATION_WORDS },
    pipeline: owner ? { reads: "job_filters.yaml", differs: dr, in_sync: dr ? dr.length === 0 : null, yaml: renderYaml(rules.filters) } : { reads: "this setting", differs: [], in_sync: true, yaml: null },
  };
}
const save = async (c: Context) => {
  const { ws, key } = await readWorkspace(c); if (key) need(key, "leads", "write");   // a read-only token never changes the rules
  const b = await body(c), cur = await rulesOf(ws);
  const rules: Rules = { filters: b.filters ? sanitizeFilters({ ...cur.rules.filters, ...Object.fromEntries(Object.entries(b.filters)) }) : cur.rules.filters, excluded_classes: b.excluded_classes === undefined ? cur.rules.excluded_classes : sanitizeClasses(b.excluded_classes) };
  const mg = b.model_gate && typeof b.model_gate === "object" ? b.model_gate.enabled === true : (await settingsOf(ws)).job_rules?.model_gate?.enabled === true;
  await put(ws, "job_rules", { ...rules, model_gate: { enabled: mg }, updated_at: new Date().toISOString() });
  if (b.profile && typeof b.profile === "object") {
    const s = await settingsOf(ws), p: Partial<Profile> = s.profile ?? {};
    await put(ws, "profile", { roles: words(b.profile.roles ?? p.roles, "profile.roles").slice(0, 12), skills: p.skills ?? [], keywords: p.keywords ?? [], locations: words(b.profile.locations ?? p.locations, "profile.locations").slice(0, 12),
      remoteOnly: b.profile.remoteOnly === undefined ? !!p.remoteOnly : b.profile.remoteOnly === true, minHourly: p.minHourly ?? null, source: p.source === "resume" ? "resume" : "manual" } satisfies Profile);
  }
  clearLeadCache();
  return c.json(await view(ws));
};
async function applyResume(ws: string, link: string, fetcher?: Fetcher) {
  const { resume, text } = await readDriveResume(link, fetcher);
  await put(ws, "resume_link", resume);
  if (resume.state === "ok") {
    const p: Partial<Profile> = (await settingsOf(ws)).profile ?? {}, f = extractProfile(text, "resume");
    await put(ws, "profile", { roles: p.roles?.length ? p.roles : f.roles, skills: f.skills, keywords: p.keywords ?? [], locations: p.locations?.length ? p.locations : f.locations, remoteOnly: !!p.remoteOnly, minHourly: p.minHourly ?? f.minHourly, source: p.source === "manual" ? "manual" : "resume" } satisfies Profile);
  }
  return resume;
}
/** Test seam: the Drive fetch is swapped for a fake in tests; production uses fetch. */
export const driveFetcher: { current: Fetcher | undefined } = { current: undefined };

export function jobRulesRoutes(app: Hono<any>) {
  app.get("/api/workspace/job-rules", async c => c.json(await view((await readWorkspace(c)).ws)));
  app.put("/api/workspace/job-rules", save);
  app.post("/api/workspace/job-rules", save);   // the UI server on :8797 forwards GET and POST only
  app.post("/api/workspace/job-rules/preview", async c => {   // the counts for rules that are not saved yet (Gmail filters: see what matches before you save)
    const { ws } = await readWorkspace(c), b = await body(c), cur = await rulesOf(ws);
    const rules: Rules = { filters: b.filters ? sanitizeFilters({ ...cur.rules.filters, ...Object.fromEntries(Object.entries(b.filters)) }) : cur.rules.filters, excluded_classes: b.excluded_classes === undefined ? cur.rules.excluded_classes : sanitizeClasses(b.excluded_classes) };
    return c.json({ counts: countLeads(rules, await jobLeads(ws)) });
  });
  app.post("/api/workspace/job-rules/resume", async c => {
    const { ws, key } = await readWorkspace(c); if (key) need(key, "leads", "write");
    const b = await body(c);
    if (b.unlink === true) { await put(ws, "resume_link", null); return c.json({ resume: null }); }
    const link = String(b.link ?? "").trim() || (await settingsOf(ws)).resume_link?.link;
    if (!link) throw new HttpError(400, "paste a Google Drive link to your resume");
    return c.json({ resume: await applyResume(ws, link, driveFetcher.current), profile: ((await settingsOf(ws)).profile ?? null) });
  });
  app.get("/api/workspace/job-rules/why", async c => {
    const { ws } = await readWorkspace(c), id = c.req.query("lead") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(400, "lead: a lead id is needed");
    const row = await withWorkspace(ws, async tx => {
      const r = (await tx.query(`${LEAD_COLS} and id = $1`, [id])).rows[0];
      if (!r) return null;
      const co = (await tx.query("select domain, linkedin_url from companies where deleted_at is null and lower(name) = lower($1) limit 1", [r.target ?? ""])).rows[0] ?? null;
      return { r, co };
    });
    if (!row) throw new HttpError(404, "no such lead");
    return c.json(whyLead((await rulesOf(ws)).rules, toLead(row.r), row.co ? { domain: row.co.domain, linkedin: row.co.linkedin_url } : null));
  });
}
