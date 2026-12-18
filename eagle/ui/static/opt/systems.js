// SYSTEMS view (UTO-6375, fleet#10001): the fleet systems catalog, what `fleet-system catalog` lists (the catalog System payload).
// One row per system: name, owner, goal with its measured baseline, stages, routines (active / paused). A system with an Eagle Eye tab
// (spec.eagle_eye.tab) links to it: job-hunt opens the Job hunt tab (#jobhunt).
// Data: GET /api/systems (eagle/ui/server.py systems_catalog). Copied from the Job hunt view (opt/jobhunt.js): the same head row, grid rows and bar.
const EESystems = (() => {
  const css = `
.syrow,.syhead{display:grid;grid-template-columns:200px minmax(0,1.4fr) minmax(0,1fr) 150px;align-items:center;column-gap:16px;padding:0 24px}
.syrow{min-height:64px;padding-top:10px;padding-bottom:10px;border-bottom:1px solid var(--ds-gray-300)}
.syhead{height:32px;margin-top:16px;border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.syrow .cell{display:flex;min-width:0;flex-direction:column;gap:4px;font:500 13px/1.35 Geist,sans-serif;color:var(--ds-gray-1000)}
.syrow .cell .m{font:500 12px/1.3 Geist,sans-serif;color:var(--ds-gray-700)}
.sy-open{display:inline-flex;align-items:center;justify-self:start;height:26px;padding:0 10px;border-radius:6px;border:1px solid var(--ds-gray-500);background:var(--ds-gray-100);color:var(--ds-gray-900);font:600 12px/1 Geist,sans-serif;text-decoration:none}
.sy-rt{display:inline-flex;align-items:center;height:20px;margin:0 4px 4px 0;padding:0 7px;border-radius:6px;border:1px solid var(--ds-gray-500);color:var(--ds-gray-900);font:600 11px/1 Geist,sans-serif}
.sy-rt.active{border-color:var(--ds-gray-500);color:var(--ds-gray-900)}
@media (max-width:760px){.syhead{display:none}.syrow{grid-template-columns:1fr;row-gap:8px;padding-left:16px;padding-right:16px}}`;
  if (!document.getElementById("ee-systems-css")) { const s = document.createElement("style"); s.id = "ee-systems-css"; s.textContent = css; document.head.appendChild(s); }

  async function load() {
    if (!EE_OWNER) throw new Error("owner only");
    return fetch(EE_URL("/api/systems", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
  }
  function row(s) {
    const {esc} = EE, g = s.goal_metric;
    const routines = (s.routines || []).map(r => `<span class="sy-rt ${r.status === "active" ? "active" : ""}" title="${esc(r.title || r.name)}${r.schedule ? " · " + esc(r.schedule) : ""}">${esc(r.name)} · ${esc(r.status)}${r.registered ? "" : " · not registered"}</span>`).join("");
    return `<div class="syrow" data-system="${esc(s.name)}">
      <div class="cell"><span class="tgt truncate">${esc(s.name)}</span><span class="m">Owner ${esc(s.owner || "—")}</span></div>
      <div class="cell"><span>${esc(s.goal || "—")}</span><span class="m">${g ? `Target ${esc(g.target)} · baseline ${esc(g.baseline)} ${esc(g.unit)} (${esc(g.baseline_window)})` : ""}</span>
        <span class="m">${esc((s.stages || []).join(" → "))}</span></div>
      <div class="cell"><div>${routines || `<span class="m">No routines</span>`}</div></div>
      <div class="cell">${s.tab ? `<a class="sy-open" href="#${esc(s.tab)}" data-system-tab="${esc(s.tab)}">Open ${esc(s.tab_label || s.tab)}</a>` : `<span class="m">No tab</span>`}</div>
    </div>`;
  }
  const head = `<div class="syhead"><span>System</span><span>Goal and stages</span><span>Routines</span><span>Tab</span></div>`;
  function list(d) {
    if (d == null) return `<div class="empty">${EE.icon("job")}Unknown: the systems catalog could not be read</div>`;
    const xs = d.systems || [];
    return head + (xs.length ? xs.map(row).join("") : `<div class="empty">${EE.icon("job")}No systems registered</div>`);
  }
  function bar(d) {
    if (d == null) return `<span class="text-[13px] text-mute">Unknown</span>`;
    const xs = d.systems || [], act = xs.reduce((n, s) => n + (s.routines || []).filter(r => r.status === "active").length, 0);
    return `<span class="text-[13px] text-mute">${xs.length} system${xs.length === 1 ? "" : "s"} · ${act} active routine${act === 1 ? "" : "s"}</span>`;
  }
  return {load, list, bar};
})();
window.EESystems = EESystems;
