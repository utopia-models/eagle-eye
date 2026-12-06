// LinkedIn data-export importer (fleet#6125). Column names are LinkedIn's own export:
//   Connections.csv: First Name, Last Name, URL, Email Address, Company, Position, Connected On  (a "Notes:" preamble precedes the header in current exports)
//   messages.csv:    CONVERSATION ID, CONVERSATION TITLE, FROM, SENDER PROFILE URL, TO, RECIPIENT PROFILE URLS, DATE, SUBJECT, CONTENT, FOLDER, IS MESSAGE DRAFT
//                    (older exports lack the two PROFILE URL columns; people are then matched by name)
// Pure functions: no database here, so the format handling is testable on its own.

/** RFC 4180: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], f = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(x => x !== "")) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x !== "")) rows.push(row);
  return rows;
}

/** Rows after the header row (the first row holding every wanted column), as objects keyed by the header. */
export function tableOf(text: string, need: string[]): Record<string, string>[] {
  const rows = parseCsv(text);
  const h = rows.findIndex(r => need.every(n => r.map(x => x.trim().toLowerCase()).includes(n.toLowerCase())));
  if (h < 0) throw new Error(`no header row with ${need.join(", ")}`);
  const head = rows[h].map(x => x.trim());
  return rows.slice(h + 1).map(r => Object.fromEntries(head.map((k, i) => [k.toUpperCase(), (r[i] ?? "").trim()])));
}

export type Classification = "recruiter" | "hiring_manager" | "classmate" | "other";
const RECRUITER = /\b(recruit\w*|talent (acquisition|partner|sourc\w*|specialist|scout)|sourcer|headhunter|staffing|executive search|resourcer|talent lead)\b/i;
const HIRING = /\b(director|vp|vice president|head of|chief|cto|cio|coo|ceo|founder|co-?founder|president|principal|(engineering|data|it|technology|product|solutions|systems|analytics|sales engineering|salesforce|business|program|project|delivery) manager|manager,? (engineering|data|it|technology|solutions|systems|analytics)|hiring manager|team lead|lead (engineer|architect|analyst))\b/i;
const CLASSMATE = /\b(student|alumn\w*|graduate|undergraduate|class of|candidate|intern|teaching assistant|research assistant|mba|ph\.?d)\b|\b(university|college|school|institute|academy)\b/i;

export type ClassifyCfg = { classmateKeywords?: string[] };
/** recruiter wins over hiring manager, which wins over classmate; everything else is other. Title (Position) first, then company for the school hint. */
export function classify(position: string, company: string, cfg: ClassifyCfg = {}): Classification {
  const t = position || "";
  if (RECRUITER.test(t)) return "recruiter";
  if (HIRING.test(t)) return "hiring_manager";
  const kw = (cfg.classmateKeywords ?? []).map(x => x.toLowerCase());
  if (CLASSMATE.test(t) || CLASSMATE.test(company || "") || kw.some(k => (t + " " + company).toLowerCase().includes(k))) return "classmate";
  return "other";
}

export const normUrl = (u: string) => (u || "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
export const normName = (s: string) => (s || "").toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
/** Company name with legal suffixes and punctuation removed, so "Acme, Inc." and "ACME" match. Same rule as the SQL in crm.ts. */
export const normCompany = (s: string) => (s || "").toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|company|gmbh)\b\.?/g, "").replace(/[^a-z0-9]/g, "");

export type Conn = { fullName: string; url: string | null; email: string | null; company: string | null; position: string | null; connectedOn: string | null; classification: Classification };
const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
/** "29 Nov 2025" (LinkedIn's format) or ISO -> YYYY-MM-DD, else null. */
export function connectedDate(s: string): string | null {
  const m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(s.trim());
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/** Connections.csv -> people. Junk is dropped: no name, "LinkedIn Member", no profile URL and no email, or the owner themself. */
export function parseConnections(text: string, cfg: ClassifyCfg & { self?: { name?: string; url?: string } } = {}) {
  const out: Conn[] = []; let junk = 0; const seen = new Set<string>();
  for (const r of tableOf(text, ["First Name", "Last Name"])) {
    const fullName = [r["FIRST NAME"], r["LAST NAME"]].filter(Boolean).join(" ").trim();
    const url = r["URL"] || null, email = /@/.test(r["EMAIL ADDRESS"] || "") ? r["EMAIL ADDRESS"].toLowerCase() : null;
    const self = (cfg.self?.url && url && normUrl(url) === normUrl(cfg.self.url)) || (cfg.self?.name && normName(fullName) === normName(cfg.self.name));
    if (!fullName || /^linkedin member$/i.test(fullName) || (!url && !email) || self) { junk++; continue; }
    const key = url ? normUrl(url) : email!;
    if (seen.has(key)) { junk++; continue; }
    seen.add(key);
    out.push({ fullName, url, email, company: r["COMPANY"] || null, position: r["POSITION"] || null, connectedOn: connectedDate(r["CONNECTED ON"] || ""),
      classification: classify(r["POSITION"] || "", r["COMPANY"] || "", cfg) });
  }
  return { people: out, junk };
}

export type Msg = { conversationId: string; from: string; fromUrl: string | null; to: string[]; toUrls: string[]; at: string | null; content: string; folder: string; draft: boolean };
/** "2024-08-13 14:22:10 UTC" -> ISO. */
export const msgDate = (s: string): string | null => { const d = new Date(s.trim().replace(" UTC", "Z").replace(" ", "T")); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const list = (s: string) => (s || "").split(",").map(x => x.trim()).filter(Boolean);
export function parseMessages(text: string): Msg[] {
  return tableOf(text, ["CONVERSATION ID", "FROM", "DATE", "CONTENT"]).map(r => ({
    conversationId: r["CONVERSATION ID"], from: r["FROM"], fromUrl: r["SENDER PROFILE URL"] || null, to: list(r["TO"]), toUrls: list(r["RECIPIENT PROFILE URLS"]),
    at: msgDate(r["DATE"] || ""), content: r["CONTENT"] || "", folder: r["FOLDER"] || "", draft: /^(yes|true)$/i.test(r["IS MESSAGE DRAFT"] || ""),
  })).filter(m => !m.draft && m.at);
}

export type Stat = { name: string; url: string | null; in: number; out: number; last: string };
/** Per counterpart (one-to-one and small threads): messages they sent / we sent, last message time. Keyed by normalised profile URL, else name. */
export function messageStats(msgs: Msg[], self: { name?: string; url?: string }) {
  const stats = new Map<string, Stat>();
  const isSelf = (name: string, url: string | null) => (self.url && url && normUrl(url) === normUrl(self.url)) || (!!self.name && normName(name) === normName(self.name));
  for (const m of msgs) {
    const fromSelf = isSelf(m.from, m.fromUrl);
    const others: { name: string; url: string | null }[] = fromSelf
      ? m.to.map((n, i) => ({ name: n, url: m.toUrls[i] ?? (m.to.length === 1 ? m.toUrls[0] ?? null : null) })).filter(o => !isSelf(o.name, o.url))
      : [{ name: m.from, url: m.fromUrl }];
    if (others.length > 4) continue;   // a broadcast, not a conversation
    for (const o of others) {
      const k = o.url ? "u:" + normUrl(o.url) : "n:" + normName(o.name);
      const s = stats.get(k) ?? { name: o.name, url: o.url, in: 0, out: 0, last: "" };
      if (fromSelf) s.out++; else s.in++;
      if (m.at! > s.last) s.last = m.at!;
      stats.set(k, s);
    }
  }
  return stats;
}

/** Likely a close contact: a real two-way thread (each side wrote at least twice) with someone who is not a recruiter. Guest confirms; this only picks who to ask about. */
export const likelyClose = (c: Classification, inn: number, out: number) => c !== "recruiter" && inn >= 2 && out >= 2;
