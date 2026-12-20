// STARTUPS + APPLICATIONS (UTO-20042, the owner 12-14 ~22:20 Cairo: "I shouldnt need to ask if I can just go into eagle eye and view everything").
// Startups: the 342 live-page startups, one sortable row each (Attio list view, https://attio.com/help/reference/managing-your-data/lists), opening into
// one record (HubSpot company record: properties, associated contacts, activity timeline, next task, https://knowledge.hubspot.com/records/work-with-records).
// Applications: every cold application with its labels and the answers the form carried, salary and location answers marked (Huntr job tracker).
// Data: GET /api/startups and /api/applications (oneshot/founder/startup_view.py, rebuilt every 10 min). Times are Eastern, labelled ET (eagle-upgrades L-05). An unreadable store is named, never hidden.
const EEStartups = (() => {
  const css = `
.st-top{display:flex;flex-wrap:wrap;gap:10px;padding:14px 24px 6px}
.st-tile{min-width:120px;padding:10px 14px;border:1px solid var(--ds-gray-400);border-radius:10px;background:var(--ds-background-100);display:flex;flex-direction:column;gap:4px}
.st-tile span{font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.st-tile b{font:700 22px/1.1 Geist,sans-serif;color:var(--ds-gray-1000);font-variant-numeric:tabular-nums}
.st-note{padding:4px 24px 10px;font:500 12px/1.45 Geist,sans-serif;color:var(--ds-gray-700)}
.st-note.bad{color:var(--uto-color-error)}
.st-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:4px 24px 10px}
.st-tools input{height:32px;min-width:220px;flex:1 1 220px;max-width:360px;padding:0 10px;border:1px solid var(--ds-gray-500);border-radius:8px;background:var(--ds-background-100);color:var(--ds-gray-1000);font:500 13px/1 Geist,sans-serif}
.st-tools button,.st-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border:1px solid var(--ds-gray-500);border-radius:999px;background:transparent;font:600 12px/1 Geist,sans-serif;color:var(--ds-gray-900);cursor:pointer}
.st-tools button[aria-pressed=true]{background:var(--ds-gray-1000);color:var(--ds-background-200);border-color:var(--ds-gray-1000)}
.st-head,.st-row{display:grid;grid-template-columns:44px minmax(0,1.5fr) 70px 80px 96px 110px 70px minmax(0,1.6fr);align-items:center;column-gap:12px;padding:0 24px}
.st-head{height:34px;border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.st-head button{all:unset;cursor:pointer}.st-head button[data-on]{color:var(--ds-gray-1000)}
.st-row{min-height:56px;padding-top:8px;padding-bottom:8px;border-bottom:1px solid var(--ds-gray-300);cursor:pointer;font:500 13px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.st-row:hover{background:var(--ds-background-100)}
.st-row[aria-expanded=true]{background:var(--ds-background-100);box-shadow:inset 2px 0 0 var(--uto-color-accent)}
.st-row .m,.st-m{font:500 12px/1.3 Geist,sans-serif;color:var(--ds-gray-700)}
.st-row .c{display:flex;flex-direction:column;gap:3px;min-width:0}
.st-row .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;display:block}
.st-n{font-variant-numeric:tabular-nums}
.st-pill{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;border:1px solid var(--ds-gray-500);font:600 11.5px/1 Geist,sans-serif;color:var(--ds-gray-900);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.st-pill.ok{color:var(--uto-color-success);border-color:currentColor}
.st-pill.bad{color:var(--uto-color-error);border-color:currentColor}
.st-pill.dim{color:var(--ds-gray-600);border-style:dashed}
.st-rec{padding:6px 24px 22px 80px;border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.st-sec h4{margin:12px 0 8px;font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.st-sec.wide{grid-column:1/-1}
.st-kv{display:grid;grid-template-columns:130px minmax(0,1fr);gap:4px 12px;font:500 13px/1.4 Geist,sans-serif;color:var(--ds-gray-1000)}
.st-kv dt{color:var(--ds-gray-700)}
.st-tbl{width:100%;border-collapse:collapse;font:500 12.5px/1.35 Geist,sans-serif;color:var(--ds-gray-1000)}
.st-tbl th{text-align:left;font:600 10.5px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700);padding:6px 8px 6px 0;border-bottom:1px solid var(--ds-gray-300)}
.st-tbl td{padding:7px 8px 7px 0;border-bottom:1px solid var(--ds-gray-200);vertical-align:top;word-break:break-word}
.st-rec a,.st-row a,.ap-row a{color:var(--uto-color-accent-text);text-decoration:underline;text-underline-offset:2px}
.st-q{color:var(--ds-gray-700)}
.ap-head,.ap-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1.5fr) 90px 110px 120px minmax(0,1.4fr);align-items:center;column-gap:12px;padding:0 24px}
.ap-head{height:34px;border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.ap-row{min-height:52px;padding-top:8px;padding-bottom:8px;border-bottom:1px solid var(--ds-gray-300);cursor:pointer;font:500 13px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.ap-row:hover,.ap-row[aria-expanded=true]{background:var(--ds-background-100)}
.ap-labels{display:flex;flex-wrap:wrap;gap:4px}
.ap-ans{padding:6px 24px 18px 24px;border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100)}
.ap-ans tr.sal td,.ap-ans tr.loc td{background:var(--ds-gray-100)}
.st-more{display:block;margin:14px auto;height:32px;padding:0 16px;border:1px solid var(--ds-gray-500);border-radius:8px;background:transparent;font:600 12.5px/1 Geist,sans-serif;color:var(--ds-gray-900);cursor:pointer}
@media (max-width:900px){
 .st-head,.ap-head{display:none}
 .st-row{grid-template-columns:34px minmax(0,1fr) auto;row-gap:4px;padding:10px 16px}
 .st-row>.x{display:none}.st-row>.nx{grid-column:2/-1}
 .st-top,.st-tools,.st-note{padding-left:16px;padding-right:16px}
 .st-rec{grid-template-columns:1fr;padding:6px 16px 18px}
 .st-kv{grid-template-columns:110px minmax(0,1fr)}
 .ap-row{grid-template-columns:minmax(0,1fr) auto;row-gap:4px;padding:10px 16px}.ap-row>.x{display:none}.ap-row>.lb{grid-column:1/-1}
 .ap-ans{padding:6px 16px 16px}
 .st-tbl.people td:nth-child(5),.st-tbl.people th:nth-child(5){display:none}
}`;
  if (!document.getElementById("ee-startups-css")) { const s = document.createElement("style"); s.id = "ee-startups-css"; s.textContent = css; document.head.appendChild(s); }
  const S = {data: {}, err: {}, open: null, apOpen: null, q: "", sort: "score", dir: -1, filter: "all", apFilter: "all", shown: 60, apShown: 80, at: {}};
  const esc = s => EE.esc(s == null ? "" : String(s));
  const ETF = new Intl.DateTimeFormat("en-GB", {timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false});
  const et = t => { if (!t) return "—"; const d = new Date(t); return isNaN(d) ? esc(t) : ETF.format(d) + " ET"; };
  const dayOnly = t => { if (!t) return "—"; const d = new Date(t); return isNaN(d) ? esc(t) : new Intl.DateTimeFormat("en-GB", {timeZone: "America/New_York", month: "short", day: "numeric"}).format(d); };
  const link = (u, t) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t || u)}</a>` : esc(t || "—");
  async function load(which, force) {
    if (!EE_OWNER) throw new Error("owner only");
    if (S.data[which] && !force && Date.now() - (S.at[which] || 0) < 60000) return S.data[which];
    const r = await fetch(EE_URL("/api/" + which, Date.now()), {cache: "no-store"});
    if (!r.ok) throw new Error("HTTP " + r.status);
    S.data[which] = await r.json(); S.at[which] = Date.now(); S.err[which] = null;
    return S.data[which];
  }
  function ensure(which) {
    if (S.data[which] || S.loading === which) return;
    S.loading = which;
    load(which).catch(e => { S.err[which] = String(e.message || e); }).finally(() => { S.loading = null; typeof APP !== "undefined" && APP.paint(false, true); });
  }
  const statusPill = s => {
    const ok = /^(submitted|sent|confirmed|page_confirmed)/.test(s || ""), bad = /^(refused|error|blocked|bounced|cancelled|unfilled|needs_answers)/.test(s || "");
    return `<span class="st-pill ${ok ? "ok" : bad ? "bad" : /queued|drafted|prepared|retry/.test(s || "") ? "" : "dim"}">${esc(String(s || "—").replace(/_/g, " "))}</span>`;
  };
  const emailPill = s => s ? `<span class="st-pill ${s === "verified" ? "ok" : s === "bounced" ? "bad" : s === "guessed" ? "dim" : ""}">${esc(s)}</span>` : "";
  const SORTS = {score: c => c.score, company: c => (c.company || "").toLowerCase(), jobs: c => c.open_jobs_n, applied: c => c.applied_n, people: c => c.emailable_n,
    outreach: c => c.emails_sent_n + c.li_sent_n, replies: c => c.replies_n, next: c => c.next?.at || "9999"};
  function rows() {
    const d = S.data.startups; if (!d) return [];
    const q = S.q.trim().toLowerCase();
    let r = d.companies.filter(c => !q || (c.company || "").toLowerCase().includes(q) || c.slug.includes(q) || c.people.some(p => (p.name || "").toLowerCase().includes(q)));
    const F = {applied: c => c.applied_n > 0, replied: c => c.replies_n > 0, nopeople: c => !c.emailable_n, fresh: c => c.post_age_days != null && c.post_age_days <= 3, held: c => /^Held|Find/.test(c.next?.what || "")};
    if (F[S.filter]) r = r.filter(F[S.filter]);
    const k = SORTS[S.sort] || SORTS.score;
    return r.slice().sort((a, b) => { const x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : 0) * S.dir || a.rank - b.rank; });
  }
  function record(c) {
    const kv = [["Personalized URL", link(c.for_url, c.for_url.replace(/^https:\/\//, ""))], ["Size", esc(c.size_band || "—") + (c.size_basis ? ` <span class="st-m">(${esc(c.size_basis)})</span>` : "")],
      ["Domain", esc(c.domain.join(", ") || "—")], ["Page role", esc(c.page_role || "—")], ["Direct Outreach", esc(c.campaign?.status || "—") + (c.campaign?.why ? ` <span class="st-m">${esc(c.campaign.why)}</span>` : "")],
      ["Next step", `<b>${esc(c.next?.what || "—")}</b>${c.next?.at ? " · " + et(c.next.at) : ""}${c.next?.why && c.next.why !== "scheduled" ? ` <span class="st-m">(${esc(c.next.why)})</span>` : ""}`],
      ["Score", `${esc(c.score)} · rank ${esc(c.rank)} of ${esc(S.data.startups.companies.length)}`]];
    const people = c.people.length ? `<table class="st-tbl people"><tr><th>Name</th><th>Role</th><th>Email</th><th>LinkedIn</th><th>Sent</th></tr>${c.people.map(p => `<tr>
      <td>${esc(p.name || "—")}${p.hold ? `<div class="st-m">hold: ${esc(p.hold)}</div>` : ""}</td><td>${esc(p.role || p.role_class)}</td>
      <td>${p.email ? esc(p.email) + " " + emailPill(p.email_status) : "—"}${p.other_emails.length ? `<div class="st-m">${p.other_emails.map(o => esc(o.email) + " (" + esc(o.status) + ")").join(", ")}</div>` : ""}</td>
      <td>${p.linkedin ? link(p.linkedin, "Profile") : "—"}${p.linkedin_touches.length ? `<div class="st-m">${p.linkedin_touches.map(t => esc(t.step + ": " + t.state)).join(", ")}</div>` : ""}</td>
      <td>${p.emails_sent.length ? p.emails_sent.map(s => esc(s.step || "email") + " " + dayOnly(s.at)).join("<br>") : "—"}</td></tr>`).join("")}</table>` : `<div class="st-m">Nobody found yet.</div>`;
    const outreach = c.outreach.length ? `<table class="st-tbl"><tr><th>When (ET)</th><th>Touch</th><th>To</th><th>State</th></tr>${c.outreach.map(o => `<tr>
      <td>${o.at ? et(o.at) : o.due ? "due " + et(o.due) : "—"}</td><td>${esc(o.step)}${o.subject ? `<div class="st-m">${esc(o.subject)}</div>` : ""}</td>
      <td>${esc(o.person || o.to || "—")}</td><td>${statusPill(o.state)}${o.hold ? `<div class="st-m">hold: ${esc(o.hold)}</div>` : ""}</td></tr>`).join("")}</table>` : `<div class="st-m">No email or LinkedIn touch yet.</div>`;
    const apps = c.applications.length ? `<table class="st-tbl"><tr><th>Job</th><th>Status</th><th>Submitted (ET)</th><th>Post to submit</th></tr>${c.applications.map(a => `<tr>
      <td>${link(a.url, a.title || "Posting")} <span class="st-m">${esc(a.ats || "")}</span></td><td>${statusPill(a.status)}${a.confirm ? ` <span class="st-m">${esc(a.confirm)}</span>` : ""}</td>
      <td>${a.submitted_at ? et(a.submitted_at) : "—"}</td><td>${a.post_to_submit_min != null ? esc(a.post_to_submit_min) + " min" : "—"}</td></tr>`).join("")}</table>` : `<div class="st-m">No application on file.</div>`;
    const jobs = c.open_jobs.length ? `<table class="st-tbl"><tr><th>Open engineering role</th><th>Posted</th></tr>${c.open_jobs.map(j => `<tr><td>${link(j.url, j.title)} <span class="st-m">${esc(j.ats || "")}</span></td><td>${dayOnly(j.posted_at)}</td></tr>`).join("")}</table>` : `<div class="st-m">No open engineering posting seen.</div>`;
    const replies = c.replies.length ? c.replies.map(r => `<div style="margin:0 0 10px"><span class="st-pill ${r.class === "positive" ? "ok" : r.class === "bounce" ? "bad" : ""}">${esc(r.class)}</span> <span class="st-m">${et(r.at)} · ${esc(r.from || "")}</span><div>${esc(r.text)}</div></div>`).join("") : `<div class="st-m">No reply yet.</div>`;
    return `<div class="st-rec" data-rec="${esc(c.slug)}">
      <section class="st-sec"><h4>Company</h4><dl class="st-kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></section>
      <section class="st-sec"><h4>Replies (${c.replies.length})</h4>${replies}</section>
      <section class="st-sec wide"><h4>People (${c.people.length} · ${c.emailable_n} emailable · ${c.linkedin_n} LinkedIn)</h4>${people}</section>
      <section class="st-sec wide"><h4>Outreach (${c.outreach.length})</h4>${outreach}</section>
      <section class="st-sec"><h4>Our applications (${c.applications.length})</h4>${apps}</section>
      <section class="st-sec"><h4>Open jobs (${c.open_jobs_n})</h4>${jobs}</section></div>`;
  }
  const H = [["score", "#"], ["company", "Company"], ["jobs", "Jobs"], ["applied", "Applied"], ["people", "People"], ["outreach", "Outreach"], ["replies", "Replies"], ["next", "Next step (ET)"]];
  function startups() {
    const d = S.data.startups;
    if (!d) { ensure("startups"); return S.err.startups ? `<div class="empty">${EE.icon("inbox")}Unknown: the startups could not be read (${esc(S.err.startups)})</div>` : `<div class="empty">${EE.icon("job")}Reading the 342 startups…</div>`; }
    const n = d.counts || {}, r = rows();
    const tiles = [["Companies", n.companies], ["Applied", n.applied], ["People", n.people], ["Emailable", n.emailable], ["Emails sent", n.emails_sent], ["Replies", n.replies]]
      .map(([l, v]) => `<div class="st-tile"><span>${l}</span><b>${esc(v ?? "—")}</b></div>`).join("");
    const chips = [["all", "All"], ["fresh", "Posted ≤3 days"], ["applied", "Applied"], ["replied", "Replied"], ["nopeople", "No emailable person"], ["held", "Held / finding"]]
      .map(([k, l]) => `<button type="button" data-st-f="${k}" aria-pressed="${S.filter === k}">${l}</button>`).join("");
    const head = `<div class="st-head">${H.map(([k, l]) => `<button type="button" data-st-sort="${k}" ${S.sort === k ? "data-on" : ""}>${l}${S.sort === k ? (S.dir < 0 ? " ↓" : " ↑") : ""}</button>`).join("")}</div>`;
    const body = r.slice(0, S.shown).map(c => `<div class="st-row" data-st="${esc(c.slug)}" aria-expanded="${S.open === c.slug}">
        <span class="st-n"><b>${esc(c.rank)}</b><div class="m">${esc(c.score)}</div></span>
        <div class="c"><span class="t">${esc(c.company)}</span><span class="m t">${esc(c.size_band || "")} · ${link(c.for_url, "Personalized URL")}</span></div>
        <span class="x st-n">${esc(c.open_jobs_n)}<div class="m">${c.post_age_days != null ? esc(c.post_age_days) + "d" : ""}</div></span>
        <span class="x">${c.applied_n ? `<span class="st-pill ok">${esc(c.applied_n)} sent</span>` : c.applications.length ? `<span class="st-pill dim">${esc(c.applications[0].status.replace(/_/g, " "))}</span>` : "—"}</span>
        <span class="x st-n">${esc(c.emailable_n)}<span class="m"> / ${esc(c.people_n)}</span><div class="m">${esc(c.linkedin_n)} LinkedIn</div></span>
        <span class="x st-n">${esc(c.emails_sent_n)} email<div class="m">${esc(c.li_sent_n)} LinkedIn</div></span>
        <span class="x st-n">${c.replies_n ? `<span class="st-pill ${c.human_replies_n ? "ok" : ""}">${esc(c.replies_n)}</span>` : "0"}</span>
        <div class="c nx"><span class="t">${esc(c.next?.what || "—")}</span><span class="m t">${c.next?.at ? (Date.parse(c.next.at) < Date.now() ? "overdue since " : "") + et(c.next.at) : esc(c.next?.why || "")}</span></div>
      </div>${S.open === c.slug ? record(c) : ""}`).join("");
    return `<div class="st-top">${tiles}</div>
      <div class="st-note${d.unreadable?.length ? " bad" : ""}">Top-10 score = fresh post + people found + applied + reply. Read ${esc(et(d.at))}${d.unreadable?.length ? " · could not read: " + esc(d.unreadable.join("; ")) : ""}</div>
      <div class="st-tools"><input type="search" placeholder="Search company or person" value="${esc(S.q)}" data-st-q>${chips}</div>${head}
      ${r.length ? body : `<div class="empty">${EE.icon("inbox")}No startup matches</div>`}
      ${r.length > S.shown ? `<button type="button" class="st-more" data-st-more>Show ${Math.min(100, r.length - S.shown)} more (${r.length - S.shown} left)</button>` : ""}`;
  }
  function applications() {
    const d = S.data.applications;
    if (!d) { ensure("applications"); return S.err.applications ? `<div class="empty">${EE.icon("inbox")}Unknown: the applications could not be read (${esc(S.err.applications)})</div>` : `<div class="empty">${EE.icon("job")}Reading the applications…</div>`; }
    const q = S.q.trim().toLowerCase(), A = d.applications;
    const F = {submitted: a => /submitted|unconfirmed/.test(a.status), answers: a => a.answers.length > 0, conflict: a => a.salary_conflict, held: a => /needs_answers|unfilled|blocked|refused|error/.test(a.status)};
    let r = A.filter(a => (!F[S.apFilter] || F[S.apFilter](a)) && (!q || (a.company || "").toLowerCase().includes(q) || (a.title || "").toLowerCase().includes(q)));
    const count = k => A.filter(F[k]).length;
    const chips = [["all", "All", A.length], ["submitted", "Submitted", count("submitted")], ["answers", "With answers", count("answers")], ["conflict", "Salary conflict", count("conflict")], ["held", "Held / refused", count("held")]]
      .map(([k, l, n]) => `<button type="button" data-ap-f="${k}" aria-pressed="${S.apFilter === k}">${l} <b>${esc(n)}</b></button>`).join("");
    const ans = a => `<div class="ap-ans">${a.salary_conflict ? `<div class="st-note bad" style="padding-left:0">Two different salary answers on this form</div>` : ""}${a.answers.length ? `<table class="st-tbl"><tr><th>Question</th><th>Answer given</th></tr>${a.answers.map(x =>
      `<tr class="${x.salary ? "sal" : x.location ? "loc" : ""}"><td class="st-q">${x.salary ? '<span class="st-pill">salary</span> ' : x.location ? '<span class="st-pill">location</span> ' : ""}${esc(x.q)}</td><td>${esc(x.a)}</td></tr>`).join("")}</table>` : `<div class="st-m">No answers recorded for this application (the form asked none, or it was not submitted).</div>`}
      <div class="st-m" style="margin-top:8px">${link(a.url, "Open the posting")}${a.unfilled ? " · unfilled: " + esc(a.unfilled) : ""}</div></div>`;
    const body = r.slice(0, S.apShown).map(a => `<div class="ap-row" data-ap="${esc(a.id)}" aria-expanded="${S.apOpen === a.id}">
        <div class="c"><span class="t">${esc(a.company)}</span></div><div class="c x"><span class="t">${esc(a.title)}</span></div>
        <span class="x st-m">${esc(a.ats || "")}</span><span>${statusPill(a.status)}</span>
        <span class="x st-m">${a.submitted_at ? et(a.submitted_at) : "posted " + dayOnly(a.posted_at)}</span>
        <div class="ap-labels lb">${a.labels.map(l => `<span class="st-pill dim">${esc(l)}</span>`).join("")}${a.answers.length ? `<span class="st-pill">${esc(a.answers.length)} answers</span>` : ""}${a.salary_conflict ? '<span class="st-pill bad">salary conflict</span>' : ""}</div>
      </div>${S.apOpen === a.id ? ans(a) : ""}`).join("");
    return `<div class="st-note">Every cold application of the last 21 days, newest first. Open a row for the answers the form carried; salary and location answers are marked. Read ${esc(et(d.at))}</div>
      <div class="st-tools"><input type="search" placeholder="Search company or role" value="${esc(S.q)}" data-st-q>${chips}</div>
      <div class="ap-head"><span>Company</span><span>Role</span><span>ATS</span><span>Status</span><span>Submitted (ET)</span><span>Labels</span></div>
      ${r.length ? body : `<div class="empty">${EE.icon("inbox")}No application matches</div>`}
      ${r.length > S.apShown ? `<button type="button" class="st-more" data-ap-more>Show ${Math.min(200, r.length - S.apShown)} more (${r.length - S.apShown} left)</button>` : ""}`;
  }
  const repaint = () => typeof APP !== "undefined" && APP.paint(false, true);
  document.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("a,input")) return;
    let x;
    if ((x = t.closest("[data-st-sort]"))) { const k = x.dataset.stSort; S.dir = S.sort === k ? -S.dir : (k === "company" || k === "next" ? 1 : -1); S.sort = k; return repaint(); }
    if ((x = t.closest("[data-st-f]"))) { S.filter = x.dataset.stF; S.shown = 60; return repaint(); }
    if ((x = t.closest("[data-ap-f]"))) { S.apFilter = x.dataset.apF; S.apShown = 80; return repaint(); }
    if (t.closest("[data-st-more]")) { S.shown += 100; return repaint(); }
    if (t.closest("[data-ap-more]")) { S.apShown += 200; return repaint(); }
    if (t.closest(".st-rec,.ap-ans")) return;
    if ((x = t.closest("[data-st]"))) { S.open = S.open === x.dataset.st ? null : x.dataset.st; history.replaceState(null, "", "#startups" + (S.open ? "/" + S.open : "")); return repaint(); }
    if ((x = t.closest("[data-ap]"))) { S.apOpen = S.apOpen === x.dataset.ap ? null : x.dataset.ap; return repaint(); }
  });
  let qt = 0;
  document.addEventListener("input", e => {
    if (!e.target.matches("[data-st-q]")) return;
    S.q = e.target.value; clearTimeout(qt);
    qt = setTimeout(() => { const pos = e.target.selectionStart; repaint(); const i = document.querySelector("[data-st-q]"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250);
  });
  { const m = location.hash.match(/^#startups\/([\w-]+)/); if (m) S.open = m[1]; }
  setInterval(() => { const v = document.body.dataset.view; if ((v === "startups" || v === "applications") && !document.hidden) load(v, true).then(repaint).catch(() => {}); }, 120000);
  const bar = view => `<span class="text-[13px] text-dim">${view === "startups" ? "342 live-page startups: everything on one row, open a row for the full record" : "Cold applications with their labels and answers"}</span>`;
  return {list: view => view === "startups" ? startups() : applications(), bar, S, load};
})();
window.EEStartups = EEStartups;
if (!EE_OWNER) document.querySelectorAll("[data-owner-tab]").forEach(b => b.hidden = true);
