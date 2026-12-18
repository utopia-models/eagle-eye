// APPLY LATENCY (UTO-20558; the owner 11-30 "apply within the first 5 minutes", 12-12 "apply RIGHT AWAY"; L-04 text < 5 min, L-05 video < 30 min):
// one strip at the head of Leads: the median minutes from the post to the text proposal and to the first video, per lane (Upwork, Startups), last 7 days.
// GET /api/v2/speed -> apply_latency_minutes (eagle/server/src/speed.ts). Real data only: an unreadable read says Unknown, a lane with no hunt says "no data", never a pass.
// Copied from opt/calls.js (an empty slot in the list, filled here and again on every repaint).
const EELatency = (() => {
  const css = `
.latstrip{border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-200);padding:12px 24px 10px}
.latstrip .ph{margin-bottom:8px;font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.latstrip .g{display:flex;flex-wrap:wrap;gap:8px}
.latstrip .t{min-width:170px;padding:9px 12px;border:1px solid var(--ds-gray-500);border-radius:8px;background:var(--ds-background-100)}
.latstrip .t span{display:block;font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.latstrip .t b{display:block;margin-top:5px;font:700 20px/1.1 Geist,sans-serif;color:var(--ds-gray-1000);font-variant-numeric:tabular-nums}
.latstrip .t i{display:block;margin-top:3px;font:500 11.5px/1.3 Geist,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.latstrip .t.over b{color:var(--uto-color-accent-text)}
@media (max-width:760px){.latstrip{padding:12px 16px 10px}.latstrip .t{flex:1 1 140px}}`;
  if (!document.getElementById("ee-latency-css")) { const s = document.createElement("style"); s.id = "ee-latency-css"; s.textContent = css; document.head.appendChild(s); }
  let D;   // undefined = not read yet, null = unreadable
  const fmt = c => c.median_min == null ? "—" : c.median_min + " min";
  function tile(lane, kind, c) {
    const cls = c.ok === false ? " over" : "", verdict = c.ok == null ? "no data" : c.ok ? "within" : "over";
    return `<div class="t${cls}" data-lat="${lane}-${kind}"><span>${lane} · ${kind}</span><b>${fmt(c)}</b><i>median, ${c.n} in ${D.days} d · target &lt; ${c.target_min} min · ${verdict}</i></div>`;
  }
  function html() {
    if (D === undefined) return "";
    if (D == null) return `<div class="ph">Apply latency</div><div class="t"><i>Unknown: the speed read failed</i></div>`;
    const L = D.lanes, name = {upwork: "Upwork", startups: "Job boards"};
    return `<div class="ph">Apply latency · median minutes from the post, last ${D.days} days</div><div class="g">` +
      ["upwork", "startups"].map(l => tile(name[l], "text", L[l].text) + tile(name[l], "video", L[l].video)).join("") + `</div>`;
  }
  const strip = () => `<section class="latstrip" data-lat-strip hidden aria-label="Apply latency"></section>`;
  function paint(root = document) {
    root.querySelectorAll?.("[data-lat-strip]").forEach(el => { const h = html(); if (el._h !== h) { el.innerHTML = h; el._h = h; } el.hidden = !h; });
  }
  async function load() {
    try {
      if (window.EE_URL && !EE_OWNER) throw new Error("owner only");
      const d = await fetch(EE_URL("/api/v2/speed", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
      D = d.apply_latency_minutes || null;
    } catch (e) { if (D === undefined) D = null; }   // keep the last good read; a failed refresh never blanks it
    paint();
    return D;
  }
  let pending = 0;
  new MutationObserver(() => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; if (D !== undefined) paint(); }); }).observe(document.documentElement, {childList: true, subtree: true});
  setInterval(() => { if (document.visibilityState === "visible") load(); }, 120000);
  load();
  return {strip, paint, load, get data() { return D; }};
})();
window.EELatency = EELatency;
