// CLIENTS view (T-005038, warm_prospect_system.md section 4): a DERIVED page over fleet.client_plan, the living plans, so it replaces
// the hand-kept client list (it was stale because it was typed). Each row: stage, score, next build, next touch, VSL type, stale flag.
// On top, the OWNER RECORDS queue: plans with next_vsl=FULL ranked by score x days since last touch x deadline, AT MOST 2 slots,
// each with the loaded script, the hosted-link target and the what-changed list. A client slot never downgrades to an intro on a
// timer: it stays and Eagle reorders. "Recorded" consumes the slot, flips the plan to awaiting reply and starts the 7-day clock.
// Data: GET /api/clients (eagle/clients/clients.py on Ra 127.0.0.1:8099, proxied by the :8797 server); POST /api/clients/take.
const EEPlans = (() => {
  const css = `
.trq{margin:16px 24px 8px;border:1px solid var(--ds-gray-500);border-radius:12px;background:var(--ds-background-100);overflow:hidden}
.trq>header{display:flex;align-items:center;gap:10px;height:40px;padding:0 16px;border-bottom:1px solid var(--ds-gray-400);font:600 13px/1 Geist,sans-serif;color:var(--ds-gray-900)}
.trq>header .c{margin-left:auto;font-weight:500;color:var(--ds-gray-900);font-variant-numeric:tabular-nums}
.trq .tr-slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--ds-gray-400)}
.tr-slot{display:flex;min-width:0;flex-direction:column;gap:10px;padding:14px 16px;background:var(--bg,var(--ds-gray-1000))}
.tr-slot.empty{align-items:center;justify-content:center;min-height:120px;color:var(--ds-gray-700);font:500 13px/1.3 Geist,sans-serif;border:0}
.tr-slot .tr-top{display:flex;align-items:baseline;gap:8px;min-width:0}
.tr-slot .tr-no{flex:none;font:700 12px/1 Geist,sans-serif;color:var(--uto-color-accent-text)}
.tr-slot .tgt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tr-slot .tr-rk{margin-left:auto;flex:none;font:500 12px/1 Geist,sans-serif;color:var(--ds-gray-700);font-variant-numeric:tabular-nums}
.tr-slot ul{margin:0;padding-left:18px;font:400 13px/1.4 Geist,sans-serif;color:var(--ds-gray-1000)}
.tr-slot details{font:400 12.5px/1.45 Geist,sans-serif;color:var(--ds-gray-1000)}
.tr-slot details summary{cursor:pointer;font-weight:600;color:var(--ds-gray-900)}
.tr-slot pre{max-height:220px;overflow:auto;margin:6px 0 0;padding:8px 10px;border-radius:8px;background:var(--ds-background-100);white-space:pre-wrap;font:400 12px/1.45 ui-monospace,monospace}
.tr-slot .tr-act{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tr-slot button.rec{height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--uto-color-accent);background:var(--uto-color-accent);color:var(--ds-gray-1000);font:600 13px/1 Geist,sans-serif;cursor:pointer}
.tr-slot button.rec:disabled{opacity:.5;cursor:default}
.trq .tr-wait{padding:8px 16px;border-top:1px solid var(--ds-gray-400);font:500 12px/1.4 Geist,sans-serif;color:var(--ds-gray-900)}
.crow{display:grid;grid-template-columns:200px 110px 70px minmax(0,1fr) minmax(0,1fr) 120px;align-items:center;column-gap:16px;min-height:64px;padding:10px 24px;border-bottom:1px solid var(--ds-gray-300)}
.chead{display:grid;grid-template-columns:200px 110px 70px minmax(0,1fr) minmax(0,1fr) 120px;column-gap:16px;align-items:center;height:32px;padding:0 24px;margin-top:8px;
  border-top:1px solid var(--ds-gray-300);border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.crow .cell{display:flex;min-width:0;flex-direction:column;gap:4px;font:500 13px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.crow .cell .m{font:500 12px/1.2 Geist,sans-serif;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.crow .score{font:700 16px/1 Geist,sans-serif;font-variant-numeric:tabular-nums;color:var(--ds-gray-1000)}
.crow .score i{font-style:normal;font-weight:500;font-size:11px;color:var(--ds-gray-700)}
.crow .cell .m.vr{overflow:visible;text-overflow:clip;white-space:normal}
.vt{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;font:600 11.5px/1 Geist,sans-serif;border:1px solid var(--ds-gray-500);color:var(--ds-gray-900);justify-self:start}
.vt.FULL{border-color:var(--ds-gray-500);background:var(--ds-gray-100);color:var(--ds-gray-900)}
.st-stale{color:var(--ds-gray-900)!important;font-weight:600!important}
@media (max-width:1100px){.trq .tr-slots{grid-template-columns:1fr}.crow,.chead{grid-template-columns:160px 96px 56px minmax(0,1fr) minmax(0,1fr) 96px;column-gap:10px;padding-left:16px;padding-right:16px}}
@media (max-width:760px){.chead{display:none}.crow{grid-template-columns:1fr 1fr;row-gap:8px}.trq{margin:12px}}`;
  if (!document.getElementById("ee-plans-css")) { const s = document.createElement("style"); s.id = "ee-plans-css"; s.textContent = css; document.head.appendChild(s); }

  async function load() {
    const d = await fetch(EE_URL("/api/clients", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
    return d;
  }
  const when = ts => ts ? EE.fmt(ts, {month: "short", day: "numeric"}) : "—";
  const txt = v => v == null ? "" : typeof v === "string" ? v : (v.what || v.title || v.text || v.ask || JSON.stringify(v));

  function slot(r, i) {
    const {esc} = EE, changed = (r.what_changed || []).map(txt).filter(Boolean);
    return `<div class="tr-slot" data-slot="${esc(r.plan_key)}">
      <div class="tr-top"><span class="tr-no">#${i + 1}</span><span class="tgt">${esc(r.client || r.plan_key)}</span><span class="tr-rk" title="score x days since last touch x deadline">rank ${esc(Math.round(r.rank))}${r.deadline ? " · due " + esc(when(r.deadline)) : ""}</span></div>
      <div><div class="meta">What changed</div>${changed.length ? `<ul>${changed.slice(0, 8).map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : `<span class="meta">nothing listed: record only on real new work</span>`}</div>
      <details${r.script ? "" : " open"}><summary>Script${r.script_ref ? ` <span class="meta">${esc(String(r.script_ref).split("/").slice(-2).join("/"))}</span>` : ""}</summary>${r.script ? `<pre>${esc(r.script)}</pre>` : `<span class="meta">no script loaded yet</span>`}</details>
      <div class="tr-act"><span class="meta">Hosted at</span>${r.hosted_link ? `<a class="sub" href="${esc(r.hosted_link)}" target="_blank" rel="noopener">${esc(r.hosted_link.replace(/^https?:\/\//, ""))}</a>` : `<span class="meta">—</span>`}
        <button class="rec ml-auto" data-take="${esc(r.plan_key)}" title="I recorded it: consume the slot, start the 7-day reply clock">Recorded</button></div>
    </div>`;
  }
  const held = w => { const why = (w.what_changed || []).map(txt).find(c => c.startsWith("NOT LIVE YET")); return why ? ` (${EE.esc(why)})` : ""; };
  function queue(d) {
    const rows = d.owner_records || [], wait = d.owner_waiting || [];
    const slots = [0, 1].slice(0, d.slots || 2).map(i => rows[i] ? slot(rows[i], i) : `<div class="tr-slot empty">Open slot · fills from the next FULL plan</div>`).join("");
    return `<section class="trq" data-trq><header>${EE.icon("rec", "")}Owner records<span class="c">${rows.length} of ${d.slots || 2} slots</span></header>
      <div class="tr-slots">${slots}</div>${wait.length ? `<div class="tr-wait">Next up: ${wait.map(w => EE.esc(w.client || w.plan_key) + held(w)).join(" · ")}</div>` : ""}</section>`;
  }
  function row(p) {
    const {esc} = EE, nb = p.next_build || {}, nt = p.next_touch || {}, v = p.next_vsl || {}, cv = p.vsl;   // cv: the client's own VSL, from its vsl_mode record (T-100187)
    const st = p.stale ? `<span class="m st-stale">stale</span>` : `<span class="m">${esc(p.state || "ok")}${p.awaiting_reply_until ? " until " + esc(when(p.awaiting_reply_until)) : ""}</span>`;
    return `<div class="crow" data-client="${esc(p.key)}">
      <div class="cell"><span class="tgt truncate">${esc(p.client || p.key)}</span><span class="m">${esc(p.relationship || "warm prospect")} · ${esc(p.key)}${p.feature ? " · #" + esc(p.feature) : ""}</span></div>
      <div class="cell"><span>${esc(p.stage || "—")}</span>${st}</div>
      <div class="cell"><span class="score" title="fit x intent x engagement">${esc(p.score ?? "—")}<i>/27</i></span></div>
      <div class="cell"><span class="m">Next build</span><span class="truncate">${nb.issue ? esc(String(nb.issue).replace(/\b[A-Z]{1,4}-\d{3,}\b[:\s-]*/g, "").trim() || "Queued") : "—"}${nb.eta ? ` <i class="meta">eta ${esc(when(nb.eta))}</i>` : ""}</span></div>
      <div class="cell"><span class="m">Next activity</span><span class="truncate">${esc(nt.channel || "—")}${nt.due ? ` · ${esc(when(nt.due))}` : ""}</span></div>
<div class="cell">${cv ? `<span class="vt ${cv.recorded ? "FULL" : "NONE"}" title="vsl_mode record ${esc(cv.slug || "")}">${cv.recorded ? "Recorded" : esc(cv.label || "Claimed")}</span><span class="m">${cv.video ? `<a href="${esc(EE_URL(cv.video))}" target="_blank" rel="noopener">Play</a> · ` : ""}${esc(cv.hunt)}</span>`
        : `<span class="vt ${esc(v.type)}" title="${esc(v.reason || "")}">${esc(v.type || "NONE")}${p.queue ? " · " + esc(p.queue) : ""}</span><span class="m vr" title="${esc(v.reason || "")}">${esc(v.reason || "")}</span>`}</div>
    </div>`;
  }
  function list(d) {
    if (d == null) return `<div class="empty">${EE.icon("client")}Unknown: the account plans could not be read</div>`;
    const plans = d.plans || [];
    // relationship per person (the owner 11-30): clients (a signed deal or payment) first, then warm prospects
    const order = p => (p.relationship === "client" ? 0 : 1);
    const sorted = plans.slice().sort((a, b) => order(a) - order(b));
    return queue(d) + `<div class="chead"><span>Account</span><span>Stage</span><span>Score</span><span>Build</span><span>Activity</span><span>VSL</span></div>`
      + (sorted.length ? sorted.map(row).join("") : `<div class="empty">${EE.icon("client")}No account plans yet</div>`);
  }
  function bar(d) {
    if (d == null) return `<span class="text-[13px] text-mute">Unknown</span>`;
    const n = (d.plans || []).length, stale = (d.plans || []).filter(p => p.stale).length;
    return `<span class="text-[13px] text-mute">${n} living plan${n === 1 ? "" : "s"} · ${(d.owner_records || []).length}/${d.slots || 2} owner slots${stale ? ` · ${stale} stale` : ""}</span>
      <span class="ml-auto inline-flex items-center gap-2 text-[12px] text-dim"><span class="dot-live"></span>${d.built ? "updated " + EE.esc(EE.exact(d.built)) : ""}</span>`;
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-take]"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    b.disabled = true; b.textContent = "Saving…";
    try {
      const r = await fetch(EE_URL("/api/clients/take"), {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({plan_key: b.dataset.take, take_ref: "eagle-eye:" + new Date().toISOString()})});
      const d = await r.json();
      if (window.EE && EE.setPlans) EE.setPlans(d.plans ? d : null);
    } catch (err) { b.disabled = false; b.textContent = "Recorded"; }
  }, true);
  return {load, list, bar};
})();
window.EEPlans = EEPlans;
