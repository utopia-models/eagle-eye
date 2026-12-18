// COLD APPS (the owner 12-13, "I want to see my cold application leads now: job board applications, with stage and status, newest first"): the Cold apps chip on Leads
// lists one row per application, not the hunts feed (that feed held one SalesBlaster dashboard row, so the chip said 1 and the list said "No leads match").
// GET /api/cold-apps (eagle/ui/cold_apps.py over job_applications + the SalesBlaster inbox). Real data only: an unreadable read says Unknown, never an empty list.
// Copied from opt/jobhunt.js (the grid rows and head, the stage chip).
const EEColdApps = (() => {
  const css = `
.ca-chips{display:flex;flex-wrap:wrap;gap:8px;padding:12px 24px 4px}
.ca-chips button{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border:1px solid var(--ds-gray-500);border-radius:999px;background:transparent;font:600 12px/1 Geist,sans-serif;color:var(--ds-gray-900);cursor:pointer}
.ca-chips button[aria-pressed=true]{border-color:var(--ds-gray-500);background:var(--ds-gray-100);color:var(--ds-gray-900)}
.ca-chips b{font-variant-numeric:tabular-nums}
.ca-sum{padding:2px 24px 10px;font:500 12px/1.4 Geist,sans-serif;color:var(--ds-gray-700)}
.carow,.cahead{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.5fr) 110px 78px 96px minmax(0,1.2fr) minmax(0,1.3fr);align-items:center;column-gap:14px;padding:0 24px}
.carow{min-height:52px;padding-top:8px;padding-bottom:8px;border-bottom:1px solid var(--ds-gray-300)}
.cahead{height:32px;border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.carow .c{display:flex;min-width:0;flex-direction:column;gap:3px;font:500 13px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.carow .c .m{font:500 12px/1.2 Geist,sans-serif;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ca-st{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;font:600 11.5px/1 Geist,sans-serif;border:1px solid var(--ds-gray-500);color:var(--ds-gray-900);justify-self:start}
.ca-st.replied,.ca-st.interview,.ca-st.offer{border-color:var(--ds-gray-500);background:var(--ds-gray-100);color:var(--ds-gray-900)}
.ca-st.rejected{color:var(--ds-gray-600);border-color:var(--ds-gray-400)}
.ca-more{display:block;margin:14px auto;height:32px;padding:0 16px;border:1px solid var(--ds-gray-500);border-radius:8px;background:transparent;font:600 12.5px/1 Geist,sans-serif;color:var(--ds-gray-900);cursor:pointer}
.ca-stats{display:flex;flex-wrap:wrap;gap:10px;padding:14px 24px 6px}
.ca-tile{min-width:150px;padding:10px 14px;border:1px solid var(--ds-gray-400);border-radius:10px;background:var(--ds-background-100);display:flex;flex-direction:column;gap:4px}
.ca-tile span{font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.ca-tile b{font:700 22px/1.1 Geist,sans-serif;color:var(--ds-gray-1000);font-variant-numeric:tabular-nums}
.ca-tile i{font:500 12px/1.3 Geist,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.ca-na{padding:2px 24px 8px;font:500 12px/1.4 Geist,sans-serif;color:var(--ds-gray-700)}.ca-na b{color:var(--uto-color-accent-text);font-variant-numeric:tabular-nums}
@media (max-width:1100px){.cahead{display:none}.carow{grid-template-columns:1fr 1fr;row-gap:6px;padding-left:16px;padding-right:16px}}`;
  if (!document.getElementById("ee-coldapps-css")) { const s = document.createElement("style"); s.id = "ee-coldapps-css"; s.textContent = css; document.head.appendChild(s); }
  const S = {stage: "all", shown: 100};
  async function load() {
    if (!EE_OWNER) throw new Error("owner only");
    return fetch(EE_URL("/api/cold-apps", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
  }
  const when = ts => ts ? EE.fmt(ts, {month: "short", day: "numeric"}) : "—";
  function row(r) {
    const {esc} = EE;
    return `<div class="carow" data-ca="${esc(r.id)}">
      <div class="c"><span class="truncate">${esc(r.company || "—")}</span>${r.contact && r.platform === "SalesBlaster email" ? `<span class="m">${esc(r.contact)}</span>` : ""}</div>
      <div class="c"><span class="truncate">${r.roleUrl ? `<a href="${esc(r.roleUrl)}" target="_blank" rel="noopener">${esc(r.role || "Posting")}</a>` : esc(r.role || "—")}</span></div>
      <div class="c"><span class="m">${esc(r.platform || "—")}</span></div>
      <div class="c"><span>${esc(when(r.appliedAt))}</span></div>
      <div class="c"><span class="ca-st ${esc(r.stage)}">${esc(r.stageLabel || r.stage)}</span></div>
      <div class="c"><span class="truncate" title="${esc(r.note || "")}">${esc(r.lastActivity || "—")}</span><span class="m">${esc(when(r.lastActivityAt))}</span></div>
      <div class="c"><span class="truncate">${esc(r.nextStep || "—")}</span></div>
    </div>`;
  }
  const head = `<div class="cahead"><span>Company</span><span>Role</span><span>Platform</span><span>Applied</span><span>Stage</span><span>Last activity</span><span>Next step</span></div>`;
  // the stat bar: one funnel read (ui/cold_apps.py funnel over the submit ledger), Last 24 h (leads: D-126, card x15n7 "24h + 5-min %") / 7 days / 30 days / all time
  function statBar(f) {
    const {esc} = EE;
    if (!f) return `<div class="ca-sum">Funnel unavailable: the submit ledger could not be read</div>`;
    const tiles = [["24h", "Last 24 h"], ["7d", "7 days"], ["30d", "30 days"], ["all", "All time"]].map(([k, l]) => { const w = f.windows?.[k]; if (!w) return "";
      return `<div class="ca-tile"><span>${l}</span><b>${esc(w.applied)}</b><i>applied · ${w.within5Pct == null ? "—" : esc(w.within5Pct) + "%"} within 5 min · ${esc(w.confirmed)} confirmed</i></div>`; }).join("");
    const na = (f.notApplied || []).map(x => `${esc(x.label)} <b>${esc(x.count)}</b>`).join(" · ");
    return `<div class="ca-stats">${tiles}</div><div class="ca-na">Not applied yet: ${na}</div>`;
  }
  function list(d) {
    const {esc} = EE;
    if (d === undefined) return `<div class="empty">${EE.icon("job")}Reading the applications…</div>`;
    if (d == null) return `<div class="empty">${EE.icon("job")}Unknown: the applications could not be read</div>`;
    const all = d.rows || [], rows = S.stage === "all" ? all : all.filter(r => r.stage === S.stage);
    const chips = [["all", "All", d.total], ...(d.stages || []).map(s => [s.stage, s.label, s.count])]
      .map(([k, l, n]) => `<button type="button" data-ca-stage="${esc(k)}" aria-pressed="${S.stage === k}">${esc(l)} <b>${esc(n)}</b></button>`).join("");
    return statBar(d.funnel) + `<div class="ca-chips">${chips}</div><div class="ca-sum">Newest activity first. ${esc(rows.length)} application${rows.length === 1 ? "" : "s"}${d.built ? " · read " + esc(EE.exact(d.built)) : ""}</div>` + head
      + (rows.length ? rows.slice(0, S.shown).map(row).join("") : `<div class="empty">${EE.icon("inbox")}No applications at this stage</div>`)
      + (rows.length > S.shown ? `<button type="button" class="ca-more" data-ca-more>Show ${Math.min(200, rows.length - S.shown)} more (${rows.length - S.shown} left)</button>` : "");
  }
  document.addEventListener("click", e => {
    const st = e.target.closest("[data-ca-stage]"), mo = e.target.closest("[data-ca-more]");
    if (!st && !mo) return;
    if (st) { S.stage = st.dataset.caStage; S.shown = 100; } else S.shown += 200;
    window.APP && APP.paint(false, true);
  });
  return {load, list, S};
})();
window.EEColdApps = EEColdApps;
