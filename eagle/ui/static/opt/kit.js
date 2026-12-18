// PLAYBOOKS (UTO-6611): the resource kit (utopia-models/resource-kit map.yaml, public, Apache-2.0) inside Hunts as a kind chip, not a tab
// (the owner cards 12-03: the tabs are Money, Hunts, Accounts). Entries are grouped by the seven ADR-0049 domains (Hunts, Funnel, Accounts, Universe,
// Finance, Life, Platform; `fleet_domains` in the map). Each entry links to its source and lists the hunts and accounts that used it: hunt sends
// cite it on their proposal_sent ledger row (kit_entries), account drafts on their contact_draft event (kit_entry); eagle/kit/kit.py reads both.
// Data: GET /api/kit (eagle/ui/server.py -> eagle/kit/kit.py playbooks()). Deep link: /?kind=playbooks#hunts, in the app eagleeye://hunts?kind=playbooks.
// Copied from the Cold apps chip (opt/jobhunt.js compact): the same strip, mn-row lines and chips.
const EEKit = (() => {
  const css = `
.kt-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;padding:12px 24px}
.kt-strip>button{border:1px solid var(--ds-gray-400);border-radius:10px;padding:10px 4px;text-align:center;background:transparent;cursor:pointer;min-width:0}
.kt-strip>button[aria-pressed=true]{border-color:var(--ds-gray-500);background:var(--ds-gray-100)}
.kt-strip b{display:block;font:600 20px/1.2 Geist,sans-serif;color:var(--uto-color-accent-text);font-variant-numeric:tabular-nums}
.kt-strip span{display:block;font:600 10px/1.2 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kt-strip i{display:block;margin-top:2px;font:500 11px/1.2 Geist,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.kt-row{cursor:default}
.kt-row .nm a{color:inherit;text-decoration:underline;text-decoration-color:var(--ds-gray-500);text-underline-offset:2px}
.kt-uses{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:2px;font:500 12px/1.35 Geist,sans-serif;color:var(--ds-gray-700)}
.kt-uses a{color:var(--uto-color-accent-text);text-decoration:none}
.kt-note{padding:4px 24px 0;font:500 12px/1.4 Geist,sans-serif;color:var(--ds-gray-700)}
@media (max-width:760px){.kt-strip{grid-template-columns:repeat(4,minmax(0,1fr));padding:12px 16px}.kt-note{padding:4px 16px 0}}`;
  if (!document.getElementById("ee-kit-css")) { const s = document.createElement("style"); s.id = "ee-kit-css"; s.textContent = css; document.head.appendChild(s); }

  const LABEL = {hunts: "Leads", funnel: "Funnel", accounts: "Accounts", universe: "Universe", finance: "Finance", life: "Life", platform: "Platform", unmapped: "Unmapped"};
  const SHOWN = 60;   // a domain can hold 150+ entries: the most used come first, the rest fold
  let DATA, ERR = false, LOADING = null;
  const K = {domain: null};

  async function load() {
    if (!EE_OWNER) throw new Error("owner only");
    return fetch(EE_URL("/api/kit", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
  }
  function ensure() {
    if (DATA || LOADING) return;
    LOADING = load().then(d => { DATA = d; ERR = false; }).catch(() => { ERR = true; }).finally(() => { LOADING = null; repaint(); });
  }
  function repaint() {
    const el = document.querySelector("[data-kit]"); if (el) el.outerHTML = list();
    const b = document.querySelector("[data-kit-bar]"); if (b) b.outerHTML = bar();
  }
  const total = () => DATA ? DATA.total : null;

  function uses(e) {
    const {esc} = EE;
    if (!e.uses) return `<div class="kt-uses"><span>Not used by a lead or account yet</span></div>`;
    const by = Object.entries(e.by_job || {}).map(([j, n]) => `${esc(j)} ${esc(n)}`).join(" · ");
    const recent = (e.recent || []).map(u => {
      const label = esc(u.label || u.ref || u.job);
      return u.link ? `<a href="${esc(u.link.startsWith("?") || u.link.startsWith("#") ? u.link : "#" + u.link)}" data-kit-use>${label}</a>` : `<span>${label}</span>`;
    }).join("");
    return `<div class="kt-uses"><span>Used ${esc(e.uses)}× (${by})</span>${recent}</div>`;
  }
  function resources(e) {
    const {esc} = EE, rs = e.resources || [];
    if (!rs.length) return "";
    const p0 = rs.filter(r => r.priority === "P0").length;
    return `<details class="kt-uses" data-kit-resources><summary>${esc(rs.length)} course resources (${esc(p0)} P0)</summary>`
      + rs.map(r => `<div><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a> <span class="mn-chip">${esc(r.priority)}</span> <span class="mn-chip">${esc(r.type)}</span></div>`).join("") + `</details>`;
  }
  function line(e) {
    const {esc} = EE, live = e.status === "chosen" || e.ring === "adopt";
    return `<div class="mn-row kt-row" data-kit-entry="${esc(e.id)}"><span class="mn-chip ${live ? "gold" : ""}">${esc(e.status || e.ring || "entry")}</span>${e.how ? `<span class="mn-chip">${esc(e.how)}</span>` : ""}
      <div class="nm">${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.target || e.id)}</a>` : esc(e.target || e.id)}</div>
      <div class="m">${esc(e.id)} · ${esc(String(e.kit_domain || "").replace(/_/g, " "))}${e.copy ? " · " + esc(String(e.copy).slice(0, 180)) : ""}</div>
      ${uses(e)}${resources(e)}</div>`;
  }
  function list() {
    if (ERR) return `<div data-kit><div class="empty">${EE.icon("job")}Unknown: the resource kit could not be read</div></div>`;
    if (!DATA) { ensure(); return `<div data-kit><div class="empty">Loading the resource kit…</div></div>`; }
    const {esc} = EE, ds = DATA.domains || [];
    const cur = ds.find(d => d.domain === K.domain) || ds.find(d => d.entries.some(e => e.uses)) || ds[0];
    if (!cur) return `<div data-kit><div class="empty">${EE.icon("inbox")}The resource kit has no entries</div></div>`;
    K.domain = cur.domain;
    const strip = ds.map(d => { const u = d.entries.filter(e => e.uses).length;
      return `<button type="button" data-kd="${esc(d.domain)}" aria-pressed="${d.domain === cur.domain}"><b>${esc(d.entries.length)}</b><span>${esc(LABEL[d.domain] || d.domain)}</span><i>${u} used</i></button>`; }).join("");
    const xs = cur.entries, head = xs.slice(0, SHOWN), rest = xs.slice(SHOWN);
    return `<div data-kit><div class="kt-strip">${strip}</div>`
      + `<div class="kt-note">${esc(LABEL[cur.domain] || cur.domain)}: ${xs.length} entr${xs.length === 1 ? "y" : "ies"}, most used first. Source: <a href="https://github.com/utopia-models/resource-kit" target="_blank" rel="noopener">utopia-models/resource-kit</a>${Object.entries(DATA.uses_readable || {}).filter(([, ok]) => !ok).map(([k]) => " · " + esc(k) + " uses unreadable").join("")}</div>`
      + (xs.length ? head.map(line).join("") : `<div class="empty">${EE.icon("inbox")}No kit entries in ${esc(LABEL[cur.domain] || cur.domain)} yet</div>`)
      + (rest.length ? `<details><summary class="empty" style="cursor:pointer">${rest.length} more in ${esc(LABEL[cur.domain] || cur.domain)}</summary>${rest.map(line).join("")}</details>` : "")
      + `</div>`;
  }
  function bar() {
    if (ERR) return `<span data-kit-bar class="text-[13px] text-mute">Unknown</span>`;
    if (!DATA) { ensure(); return `<span data-kit-bar class="text-[13px] text-mute">Playbooks</span>`; }
    return `<span data-kit-bar class="text-[13px] text-mute">Playbooks · ${EE.esc(DATA.total)} kit entries · ${EE.esc(DATA.used)} used by leads and accounts</span>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-kd]"); if (!b) return;
    K.domain = b.dataset.kd; repaint();
  });
  return {load, list, bar, total, ensure};
})();
window.EEKit = EEKit;
