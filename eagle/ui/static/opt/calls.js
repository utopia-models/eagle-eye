// UPCOMING CALLS (Tyler 12-03, UTO-6400): "in hunts or roosts ... it's clear that they have a call coming up on the main row and when I open the page ...
// to prepare for the call and even maybe start building or send a VSL."
// Data: GET /api/calls (eagle/ui/upcoming_calls.py: fleet.events booking_event, each booking linked to its roost / hunt / job-hunt row).
// A row draws an empty slot `<span data-uc="KEY|KEY">`; this file fills every slot (and the page's call card, and the strip) from the one list, and
// again whenever a list repaints (MutationObserver), so no view needs to wait for the calls to load. Sand gold only (tokens.css).
// Times: ET first (the one Eagle zone, rule L-05) and Cairo beside it because that is where the other side of the call is.
const EECalls = (() => {
  const css = `
.ucpill{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:24px;padding:4px 9px;border-radius:7px;border:1px solid var(--uto-color-geist-gray-500);background:var(--uto-color-surface);
  color:var(--uto-color-accent);font:600 12px/1.3 Inter,sans-serif;white-space:normal;overflow:hidden;font-variant-numeric:tabular-nums}
.ucpill .i{flex:none;width:13px;height:13px;color:var(--uto-color-accent)}
.ucpill .t{min-width:0;overflow-wrap:anywhere}.ucpill .z{font-weight:500;color:var(--uto-color-accent)}
.ucpill.soon{border-color:var(--uto-color-accent);background:var(--uto-color-surface-hover)}
.ucslot{display:contents}.rcrow>.ucslot{display:block;grid-column:1/-1}.ucslot:empty{display:none}
.ucslot .ucpill{display:flex;width:fit-content;margin:4px 0 2px}
.rcrow>.ucslot .ucpill{grid-column:1/-1;width:fit-content;max-width:100%}.rrow .who{min-width:0}
.ucstrip{border-bottom:1px solid var(--uto-color-surface-hover);background:var(--uto-color-bg-deep);padding:12px 24px 10px}
.ucstrip .ph{display:flex;align-items:baseline;gap:8px;margin-bottom:8px;font:600 11px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.ucstrip .ph b{color:var(--uto-color-accent)}
.ucstrip ol{display:flex;gap:8px;margin:0;padding:0;list-style:none;overflow-x:auto;scroll-snap-type:x mandatory}
.ucstrip li{flex:0 0 auto;min-width:210px;max-width:280px;scroll-snap-align:start;padding:9px 12px;border:1px solid var(--uto-color-geist-gray-500);border-radius:8px;background:var(--uto-color-bg);cursor:pointer}
.ucstrip li:hover{background:var(--uto-color-surface);border-color:var(--uto-color-accent)}
.ucstrip li .n{font:600 13px/1.2 Inter,sans-serif;color:var(--uto-color-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ucstrip li .w{margin-top:4px;font:600 12px/1.2 Inter,sans-serif;color:var(--uto-color-accent);font-variant-numeric:tabular-nums}
.ucstrip li .m{margin-top:3px;font:500 11.5px/1.3 Inter,sans-serif;color:var(--uto-color-ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.uccard-host:empty{display:none}
.uccard{border:1px solid var(--uto-color-geist-gray-500);border-radius:12px;background:var(--uto-color-bg);margin:0 0 16px;overflow:hidden}
.uccard .h{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--uto-color-geist-gray-300);font:600 13px/1 Inter,sans-serif;color:var(--uto-color-accent)}
.uccard .h .i{width:15px;height:15px;color:var(--uto-color-accent)}.uccard .h .cnt{margin-left:auto;font-weight:500;color:var(--uto-color-ink-3)}
.uccard .b{padding:6px 16px 14px}
.uccard .call+.call{border-top:1px solid var(--uto-color-geist-gray-300);margin-top:8px}
.uccard .p{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;padding:7px 0;font:500 13px/1.4 Inter,sans-serif;color:var(--uto-color-ink)}
.uccard .p .k{font:600 11px/1.6 Inter,sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.uccard .p .v{min-width:0;overflow-wrap:anywhere}.uccard .p .v .d{display:block;font-weight:400;color:var(--uto-color-ink-3);font-size:12px}
.uccard a{color:var(--uto-color-accent);text-decoration:none;border-bottom:1px solid var(--uto-color-geist-gray-500)}.uccard a:hover{color:var(--uto-color-accent);border-color:var(--uto-color-accent)}
.uccard .st{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:5px;border:1px solid var(--uto-color-geist-gray-400);font:600 11.5px/1 Inter,sans-serif;color:var(--uto-color-ink-2)}
.uccard .st.on{border-color:var(--uto-color-geist-gray-500);background:var(--uto-color-surface);color:var(--uto-color-accent)}
.uccard .acts{display:flex;flex-wrap:wrap;gap:8px;padding-top:10px}
.uccard .acts button{height:34px;padding:0 14px;border-radius:8px;border:1px solid var(--uto-color-accent);background:var(--uto-color-accent);color:var(--uto-color-bg-deep,var(--uto-color-bg-deep));font:600 13px/1 Inter,sans-serif;cursor:pointer}
.uccard .acts button.alt{background:transparent;color:var(--uto-color-accent)}
.uccard .acts button:hover{filter:brightness(1.08)}.uccard .acts button[disabled]{opacity:.55;cursor:default;filter:none}
@media (max-width:760px){.ucstrip{padding:12px 16px 10px}.uccard .p{grid-template-columns:78px minmax(0,1fr)}.uccard .acts button{flex:1 1 140px}}`;
  if (!document.getElementById("ee-calls-css")) { const s = document.createElement("style"); s.id = "ee-calls-css"; s.textContent = css; document.head.appendChild(s); }

  let CALLS = null, BUSY = false;   // null = not read yet or unreadable
  const esc = s => (window.EE ? EE.esc(s) : String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])));
  const ic = n => (window.EE && EE.icon ? EE.icon(n, "") : "");
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const cairoClock = ts => new Date(ts).toLocaleString("en-US", {timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit"});
  const etClock = ts => new Date(ts).toLocaleString("en-US", {timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});

  /** The slot a row draws: its keys are everything that can name this row. */
  const slot = (...keys) => `<span class="ucslot" data-uc="${esc(keys.filter(Boolean).join("|"))}"></span>`;
  const matches = keys => (CALLS || []).filter(c => keys.some(k => c.keys.includes(k)));
  const keysOf = el => String(el.dataset.uc || el.dataset.ucCard || "").split("|").filter(Boolean);
  const when = c => `${etClock(c.start)} ET`;
  const host = c => c.host || "Tyler Youk";

  function pill(c) {
    const soon = c.inMinutes < 24 * 60;
    return `<span class="ucpill${soon ? " soon" : ""}" data-uc-chain="${esc(c.chain)}" title="Upcoming call with ${esc(host(c))}: ${esc(when(c))} · ${esc(cairoClock(c.start))} Cairo">${ic("rec")}
      <span class="t">Upcoming call · ${esc(when(c))} <span class="z">· ${esc(cairoClock(c.start))} Cairo · ${esc(host(c))}</span></span></span>`;
  }
  const prop = (k, v) => v ? `<div class="p"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>` : "";
  function callCard(c) {
    const pj = c.prep, job = pj?.job;
    const prep = !pj ? `<span class="st">No prep job yet</span>`
      : `<a href="${esc(job?.url || "/" + String(pj.issue).split("-")[0] + "/issues/" + pj.issue)}" target="_blank" rel="noopener">${esc(pj.issue)}</a> ` + (pj.cancelled ? `<span class="st">cancelled</span>`
        : job?.status ? `<span class="st on">${esc(String(job.status).replace(/_/g, " "))}</span>` : `<span class="st" title="This host holds no Paperclip key">status not readable here</span>`)
        + (job?.title ? `<span class="d">${esc(job.title)}</span>` : "");
    return `<div class="call" data-chain="${esc(c.chain)}">
      ${prop("When", `${esc(when(c))}<span class="d">${esc(cairoClock(c.start))} Cairo · with ${esc(host(c))} · ${esc(c.event)}</span>`)}
      ${prop("Meet", c.meet ? `<a href="${esc(c.meet)}" target="_blank" rel="noopener">${esc(c.meet.replace(/^https?:\/\//, ""))}</a>` : `<span class="st">no link yet</span>`)}
      ${prop("Topic", c.topic ? esc(c.topic) : `<span class="st">not given</span>`)}
      ${prop("Role link", c.roleUrl ? `<a href="${esc(c.roleUrl)}" target="_blank" rel="noopener">${esc(c.roleUrl.replace(/^https?:\/\//, "").slice(0, 60))}</a>` : "")}
      ${prop("Tier", `<span class="st${c.tier.key === "deposit" ? " on" : ""}">${esc(c.tier.label)}</span>`)}
      ${prop("Prep job", prep)}
      <div class="acts"><button data-uc-act="build" data-chain="${esc(c.chain)}"${c.buildRequested ? " disabled" : ""}>${c.buildRequested ? "Build requested" : "Start build"}</button>
        <button class="alt" data-uc-act="vsl" data-chain="${esc(c.chain)}"${c.vslQueued ? " disabled" : ""}>${c.vslQueued ? "VSL queued on /record" : "Queue VSL"}</button></div>
    </div>`;
  }
  const card = (...keys) => `<section class="uccard-host" data-uc-card="${esc(keys.filter(Boolean).join("|"))}" data-card="calls"></section>`;
  const cardHTML = cs => `<div class="uccard"><div class="h">${ic("rec")}Upcoming call${cs.length > 1 ? "s" : ""}<span class="cnt">${esc(cs[0].name || cs[0].email || "")}</span></div><div class="b">${cs.map(callCard).join("")}</div></div>`;

  function stripHTML(view) {
    const cs = (CALLS || []).filter(c => view === "hunts" ? c.view === "hunts" || c.view === "unlinked" : c.view === view);
    if (!cs.length) return "";
    return `<div class="ph">${ic("rec")}Upcoming calls <b>${cs.length}</b></div><ol>${cs.map(c => `<li data-uc-go="${esc(c.keys.join("|"))}" data-view="${esc(c.view)}" title="${esc(c.topic || "")}">
      <div class="n">${esc(c.row?.name || c.name || c.email || "Booked call")}</div><div class="w">${esc(when(c))}</div>
      <div class="m">${esc(cairoClock(c.start))} Cairo · ${esc(host(c))}${c.tier.key === "deposit" ? " · " + esc(c.tier.label) : ""}</div></li>`).join("")}</ol>`;
  }
  const strip = view => `<section class="ucstrip" data-uc-strip="${esc(view)}" hidden aria-label="Upcoming calls"></section>`;

  function paint(root = document) {
    root.querySelectorAll?.("[data-uc]").forEach(el => {
      const c = matches(keysOf(el))[0], h = c ? pill(c) : "";
      if (el._h !== h) { el.innerHTML = h; el._h = h; }
    });
    root.querySelectorAll?.("[data-uc-card]").forEach(el => {
      const cs = matches(keysOf(el)), h = cs.length ? cardHTML(cs) : "";
      if (el._h !== h && !el.contains(document.activeElement)) { el.innerHTML = h; el._h = h; }
    });
    root.querySelectorAll?.("[data-uc-strip]").forEach(el => {
      const h = stripHTML(el.dataset.ucStrip); if (el._h !== h) { el.innerHTML = h; el._h = h; } el.hidden = !h;
    });
  }
  async function load() {
    try {
      const d = await fetch((window.EE_URL ? EE_URL("/api/calls", Date.now()) : "/api/calls?_=" + Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
      CALLS = d.calls || [];
    } catch (e) { /* keep the last good list; an unreadable ledger never blanks the rows */ }
    paint();
    return CALLS;
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-uc-act]");
    if (b) {
      e.stopPropagation(); if (b.disabled) return; b.disabled = true; const t = b.textContent; b.textContent = "…";
      try {
        const r = await fetch("/api/calls/action", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({chain: b.dataset.chain, action: b.dataset.ucAct})});
        if (!r.ok) throw new Error(r.status);
        b.textContent = b.dataset.ucAct === "build" ? "Build requested" : "VSL queued on /record";
        const c = (CALLS || []).find(x => x.chain === b.dataset.chain); if (c) { if (b.dataset.ucAct === "build") c.buildRequested = true; else c.vslQueued = true; }
      } catch (err) { b.disabled = false; b.textContent = t + " (failed, retry)"; }
      return;
    }
    const li = e.target.closest("[data-uc-go]");
    if (li) {   // a strip tile opens its row's page: the row is in the list when it is on screen, else its tab
      const keys = li.dataset.ucGo.split("|"), row = [...document.querySelectorAll("[data-row]")].find(r => keys.some(k => r.querySelector(`[data-uc~="${k}"], [data-uc*="${k}"]`)));
      if (row) row.click();
    }
  }, true);
  let pending = 0;
  new MutationObserver(() => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; if (CALLS) paint(); }); }).observe(document.documentElement, {childList: true, subtree: true});
  setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
  return {load, paint, slot, card, strip, pill, matches, get calls() { return CALLS; }, norm};
})();
window.EECalls = EECalls;
