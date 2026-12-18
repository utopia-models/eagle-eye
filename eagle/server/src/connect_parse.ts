// Pure parsers for the one connect flow (no database import, so they test without pg).
export type Contact = { fullName: string; email: string | null; title: string | null; source: string };

function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else f += ch;
  }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}

// Google Contacts "Google CSV" or "Outlook CSV" export: First Name, Last Name, Name, E-mail 1 - Value, Organization Title ...
export function parseGoogleCsv(text: string): Contact[] {
  const rows = csvRows(text.replace(/^﻿/, "")); if (rows.length < 2) return [];
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = (...names: string[]) => h.findIndex(x => names.includes(x));
  const iFirst = col("first name"), iLast = col("last name"), iName = col("name", "display name", "full name");
  const iMail = h.findIndex(x => x === "e-mail 1 - value" || x === "email 1 - value" || x === "e-mail address" || x === "email");
  const iTitle = col("organization title", "organization 1 - title", "job title");
  const out: Contact[] = [];
  for (const r of rows.slice(1)) {
    const g = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const email = g(iMail).split(":::")[0].trim().toLowerCase() || null;
    const fullName = g(iName) || [g(iFirst), g(iLast)].filter(Boolean).join(" ") || (email ? email.split("@")[0] : "");
    if (!fullName) continue;
    out.push({ fullName, email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null, title: g(iTitle) || null, source: "google_contacts" });
  }
  return out;
}

