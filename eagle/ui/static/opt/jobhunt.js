// JOB HUNT view (the owner cards 12-03, chief-of-staff/funnel/example-funnel.md section 5; UTO-6316): the Job posts hub becomes ONE table over
// the job-hunt pipeline: one row per company + role, whatever lane reached it. Named-person outreach (founder one-shots, named hiring
// managers, LinkedIn) leads; job boards are background volume, so their rows sit below and are folded by default.
// Stages: Target -> Applied/Reached -> Replied -> Screen booked -> Interviewing -> Offer -> Paid; Closed.
// Data: GET /api/job-search (eagle/ui/server.py -> eagle/job_search/job_hunt.py rows over Eagle Eye `deals` pipeline job_hunt + `deal_events`).
// Copied from the Clients view (opt/plans.js): the same head row, grid rows and bar.
const EEJobHunt = (() => {
  const css = `
.jh-funnel{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:1px;margin:16px 24px 8px;border:1px solid var(--ds-gray-400);border-radius:12px;overflow:hidden;background:var(--ds-gray-400)}
.jh-funnel>div{display:flex;flex-direction:column;gap:6px;padding:12px 14px;background:var(--bg,var(--ds-gray-1000))}
.jh-funnel b{font:700 20px/1 Geist,sans-serif;font-variant-numeric:tabular-nums;color:var(--ds-gray-1000)}
.jh-funnel span{font:600 11px/1.2 Geist,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:var(--ds-gray-700)}
.jh-funnel>div.closed b{color:var(--ds-gray-700)}
.jh-lane{display:flex;align-items:center;gap:10px;height:40px;margin-top:8px;padding:0 24px;border-top:1px solid var(--ds-gray-300);font:600 13px/1 Geist,sans-serif;color:var(--ds-gray-1000)}
.jh-lane .c{margin-left:auto;font-weight:500;color:var(--ds-gray-900);font-variant-numeric:tabular-nums}
.jhrow,.jhhead{display:grid;grid-template-columns:220px minmax(0,1fr) 130px minmax(0,1fr) 110px;align-items:center;column-gap:16px;padding:0 24px}
.jhrow{min-height:56px;padding-top:8px;padding-bottom:8px;border-bottom:1px solid var(--ds-gray-300)}
.jhhead{height:32px;border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.jhrow .cell{display:flex;min-width:0;flex-direction:column;gap:4px;font:500 13px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.jhrow .cell .m{font:500 12px/1.2 Geist,sans-serif;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jh-st{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;font:600 11.5px/1 Geist,sans-serif;border:1px solid var(--ds-gray-500);color:var(--ds-gray-900);justify-self:start}
.jh-st.replied,.jh-st.screen_booked,.jh-st.interviewing,.jh-st.offer,.jh-st.paid{border-color:var(--ds-gray-500);background:var(--ds-gray-100);color:var(--ds-gray-900)}
.jh-st.closed{color:var(--ds-gray-600);border-color:var(--ds-gray-400)}
details.jh-board>summary{list-style:none;cursor:pointer}
details.jh-board>summary::-webkit-details-marker{display:none}
@media (max-width:1100px){.jh-funnel{grid-template-columns:repeat(4,minmax(0,1fr))}.jhrow,.jhhead{grid-template-columns:160px minmax(0,1fr) 120px minmax(0,1fr) 90px;column-gap:10px;padding-left:16px;padding-right:16px}}
@media (max-width:760px){.jhhead{display:none}.jhrow{grid-template-columns:1fr 1fr;row-gap:6px}.jh-funnel{margin:12px;grid-template-columns:repeat(2,minmax(0,1fr))}}`;
  if (!document.getElementById("ee-jobhunt-css")) { const s = document.createElement("style"); s.id = "ee-jobhunt-css"; s.textContent = css; document.head.appendChild(s); }

  async function load() {
    if (!EE_OWNER) throw new Error("owner only");
    return fetch(EE_URL("/api/job-search", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
  }
  const when = ts => ts ? EE.fmt(ts, {month: "short", day: "numeric"}) : "—";
  const BOARD_SHOWN = 50;   // board rows are volume: the newest 50 are drawn, the count says how many exist

  function row(r) {
    const {esc} = EE, last = (r.timeline || [])[r.timeline.length - 1] || {};
    return `<div class="jhrow" data-jh="${esc(r.id)}">
      <div class="cell"><span class="tgt truncate">${esc(r.company || "—")}</span>${window.EECalls ? EECalls.slot("deal:" + r.id) : ""}<span class="m">${esc(r.lane === "named_person" ? "Named person" : "Job board")}${r.contact ? " · " + esc(r.contact) : ""}</span></div>
      <div class="cell"><span class="truncate">${r.roleUrl ? `<a href="${esc(r.roleUrl)}" target="_blank" rel="noopener">${esc(r.role || "Role link")}</a>` : esc(r.role || "—")}</span><span class="m">${esc(r.events)} event${r.events === 1 ? "" : "s"} · opened ${esc(when(r.openedAt))}</span></div>
      <div class="cell"><span class="jh-st ${esc(r.stage)}">${esc(r.stageLabel || r.stage)}</span></div>
      <div class="cell"><span class="m">Last</span><span class="truncate" title="${esc(last.note || "")}">${esc(last.kind || "—")}${last.source ? ` <i class="meta">${esc(String(last.source).split(":")[0])}</i>` : ""}</span></div>
      <div class="cell"><span>${esc(when(r.lastEventAt))}</span></div>
      ${window.EECalls ? `<div style="grid-column:1/-1">${EECalls.card("deal:" + r.id)}</div>` : ""}
    </div>`;
  }
  function funnel(d) {
    return `<div class="jh-funnel">${(d.summary?.stages || []).map(s => `<div class="${EE.esc(s.stage)}"><b>${EE.esc(s.count)}</b><span>${EE.esc(s.label)}</span></div>`).join("")}</div>`;
  }
  const head = `<div class="jhhead"><span>Company</span><span>Role</span><span>Stage</span><span>Last event</span><span>When</span></div>`;
  function list(d) {
    if (d == null) return `<div class="empty">${EE.icon("job")}Unknown: the job-search table could not be read</div>`;
    const rows = d.rows || [], named = rows.filter(r => r.lane === "named_person"), board = rows.filter(r => r.lane !== "named_person");
    const live = board.filter(r => r.stage !== "closed" && r.stage !== "reached"), rest = board.filter(r => !live.includes(r));
    return (window.EECalls ? EECalls.strip("jobhunt") : "") + funnel(d)
      + `<div class="jh-lane">${EE.icon("net", "")}Named-person outreach<span class="c">${named.length} row${named.length === 1 ? "" : "s"}</span></div>` + head
      + (named.length ? named.map(row).join("") : `<div class="empty">${EE.icon("net")}No named-person rows yet</div>`)
      + (live.length ? `<div class="jh-lane">${EE.icon("job", "")}Job boards: answered<span class="c">${live.length}</span></div>` + head + live.map(row).join("") : "")
      + `<details class="jh-board"><summary class="jh-lane">${EE.icon("job", "")}Job boards: applied and closed (background volume)<span class="c">${rest.length}${rest.length > BOARD_SHOWN ? ` · newest ${BOARD_SHOWN} shown` : ""}</span></summary>`
      + head + rest.slice(0, BOARD_SHOWN).map(row).join("") + `</details>`;
  }
  function bar(d) {
    if (d == null) return `<span class="text-[13px] text-mute">Unknown</span>`;
    const s = d.summary || {}, open = (d.rows || []).filter(r => r.stage !== "closed" && r.stage !== "paid").length;
    return `<span class="text-[13px] text-mute">${s.total || 0} rows · ${open} open · ${s.lanes?.named_person || 0} named-person</span>
      <span class="ml-auto inline-flex items-center gap-2 text-[12px] text-dim"><span class="dot-live"></span>${d.built ? "updated " + EE.esc(EE.exact(d.built)) : ""}</span>`;
  }
  // The Cold apps chip inside Hunts (the owner 12-03, "why not just have a filter in hunts?"): the pipeline strip, then the rows of the open saved view.
  // Default view is Replied, so 400+ applications never bury the replies.
  const REPLIED = ["replied", "screen_booked", "interviewing", "offer", "paid"];
  const cnt = (d, ks) => (d.summary?.stages || []).filter(s => ks.includes(s.stage)).reduce((a, s) => a + s.count, 0);
  function compact(d) {
    if (d == null) return `<div class="empty">${EE.icon("job")}Unknown: the job-search table could not be read</div>`;
    const {esc} = EE, v = EEJobHunt.view, rows = (d.rows || []).filter(r => v === "all" || (v === "replied" ? REPLIED.includes(r.stage) : r.stage === "reached"))
      .sort((a, b) => Date.parse(b.lastEventAt || 0) - Date.parse(a.lastEventAt || 0));
    const strip = [[d.summary.total - cnt(d, ["target"]), "Applied"], [cnt(d, REPLIED), "Replied"], [cnt(d, ["screen_booked", "interviewing"]), "Screen"], [cnt(d, ["offer", "paid"]), "Offer"]]
      .map(([n, l]) => `<div><b>${esc(n)}</b><span>${l}</span></div>`).join("");
    const line = r => `<div class="mn-row" data-jh="${esc(r.id)}" style="cursor:default"><span class="mn-chip">${r.lane === "named_person" ? "Named person" : "Job boards"}</span><span class="mn-chip ${REPLIED.includes(r.stage) ? "gold" : ""}">${esc(r.stageLabel || r.stage)}</span>
      <div class="nm">${r.roleUrl ? `<a href="${esc(r.roleUrl)}" target="_blank" rel="noopener">${esc(r.role || "Role link")}</a>` : esc(r.role || "—")}</div>
      <div class="m">${esc(r.company || "—")} · ${esc(REPLIED.includes(r.stage) ? "replied" : r.stage === "closed" ? "closed" : "applied")} ${esc(when(r.lastEventAt))}</div></div>`;
    return `<div class="jc-strip">${strip}</div>` + (rows.length ? rows.slice(0, BOARD_SHOWN).map(line).join("") + (rows.length > BOARD_SHOWN ? `<div class="empty">Newest ${BOARD_SHOWN} of ${rows.length} shown</div>` : "") : `<div class="empty">${EE.icon("inbox")}Nothing in this view yet</div>`);
  }
  // the line and chip styles the Money tab used to define (moved here with UTO-8685; kit.js reuses them)
  const row_css = `.mn-row{max-width:760px;padding:12px 24px;border-bottom:1px solid var(--ds-gray-300);cursor:pointer}
.mn-row:hover{background:var(--ds-background-100)}
.mn-row .nm{margin-top:7px;font:600 15px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.mn-row .m{margin-top:2px;font:400 12px/1.4 Geist,sans-serif;color:var(--ds-gray-700)}
.mn-chip{display:inline-flex;align-items:center;height:22px;margin-right:6px;padding:0 9px;border:1px solid var(--ds-gray-500);border-radius:999px;font:600 11px/1 Geist,sans-serif;color:var(--ds-gray-900);white-space:nowrap}
.mn-chip.gold{border-color:var(--ds-gray-500);color:var(--uto-color-accent-text)}
@media (max-width:760px){.mn-row{padding-left:14px;padding-right:14px}}`;
  { const st = document.createElement("style"); st.id = "ee-row-css"; st.textContent = row_css; document.head.appendChild(st); }
  const strip_css = `.jc-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:12px 24px;max-width:760px}.jc-strip>div{border:1px solid var(--ds-gray-400);border-radius:10px;padding:10px 6px;text-align:center}.jc-strip b{display:block;font:600 20px/1.2 Geist,sans-serif;color:var(--uto-color-accent-text);font-variant-numeric:tabular-nums}.jc-strip span{font:600 10px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}@media (max-width:760px){.jc-strip{padding:12px 14px}}`;
  { const st = document.createElement("style"); st.textContent = strip_css; document.head.appendChild(st); }
  return {load, list, bar, compact, view: "replied"};
})();
window.EEJobHunt = EEJobHunt;
