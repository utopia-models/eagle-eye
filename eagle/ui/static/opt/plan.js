// PLAN tab (Tyler cards 12-01 ~22:15 ET, UTO-4447): four blocks, every number measured by GET /api/plan, never typed in.
//   Goals with live numbers | Today's videos (planned / recorded / sent) | Brand hub (each page with a live HTTP check) | People
// A number the server could not measure shows "—", never 0. Targets come from the server's PLAN_CONFIG; no target = no "of N".
const EEPlan = (() => {
  let D = null, ERR = null, timer = null;
  const css = `
.plan{padding:20px 24px 40px;display:grid;gap:28px;max-width:1180px}
.plan h3{font:600 11px/1 Inter,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-10);margin:0 0 12px;display:flex;align-items:center;gap:10px}
.plan h3 i{font-style:normal;letter-spacing:0;text-transform:none;color:var(--ink-9);font-weight:500}
.pgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
.pcard{border:1px solid var(--ink-5);background:var(--ink-2);border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;min-width:0}
.pcard .k{font:500 12px/1.2 Inter,sans-serif;color:var(--ink-11)}
.pcard .v{font:600 28px/1.1 Inter,sans-serif;color:var(--gold-12);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.pcard .v small{font-size:14px;color:var(--ink-10);font-weight:500}
.pcard .s{font:400 12px/1.35 Inter,sans-serif;color:var(--ink-10)}
.pcard .bar{height:4px;border-radius:2px;background:var(--ink-5);overflow:hidden}.pcard .bar b{display:block;height:100%;background:var(--gold-9)}
.pcard.none .v{color:var(--ink-9)}
.prow{display:grid;grid-template-columns:12px minmax(0,1fr) 70px 70px;gap:12px;align-items:center;padding:10px 4px;border-bottom:1px solid var(--ink-5);font:400 13px/1.3 Inter,sans-serif;color:var(--ink-12)}
.prow a{color:inherit;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.prow .dot{width:9px;height:9px;border-radius:50%;background:#4caf7a}.prow.bad .dot{background:#e08a72}
.prow .c{font-variant-numeric:tabular-nums;color:var(--ink-11);text-align:right}.prow.bad .c{color:#e08a72}
.pnext{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) 110px;gap:12px;padding:9px 4px;border-bottom:1px solid var(--ink-5);font:400 13px/1.3 Inter,sans-serif}
.pnext span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pnext .o{color:var(--ink-10);text-align:right;text-transform:capitalize}
@media (max-width:760px){.plan{padding:16px}.pnext{grid-template-columns:1fr}.pnext .o{text-align:left}}`;
  if (!document.getElementById("ee-plan-css")) { const s = document.createElement("style"); s.id = "ee-plan-css"; s.textContent = css; document.head.appendChild(s); }

  const esc = s => EE.esc(String(s ?? ""));
  const has = v => v != null && !Number.isNaN(v);
  const num = v => has(v) ? Number(v).toLocaleString() : "—";
  const usd = c => has(c) ? "$" + Math.round(c / 100).toLocaleString() : "—";
  const bar = (v, t) => has(v) && t ? `<div class="bar" role="progressbar" aria-valuenow="${v}" aria-valuemax="${t}"><b style="width:${Math.min(100, Math.round(v / t * 100))}%"></b></div>` : "";
  const card = (k, v, sub, t, cur, f = num) => `<div class="pcard ${has(cur) ? "" : "none"}" data-plan-card="${esc(k)}"><div class="k">${esc(k)}</div><div class="v">${v}${t ? ` <small>of ${f(t)}</small>` : ""}</div>${bar(cur, t)}<div class="s">${sub}</div></div>`;

  function goals(d) {
    const g = d.goals, t = d.targets || {};
    const ch = (g.sends.by_channel || []).map(c => `${esc(c.channel)} ${c.today}`).join(" · ") || "none today";
    return `<section data-plan="goals"><h3>Goals <i>live numbers</i></h3><div class="pgrid">
      ${card("December cash", usd(g.cash.paid_cents), `paid this month · won not yet paid ${usd(g.cash.won_cents)} · open pipeline ${usd(g.cash.pipeline_cents)} (${num(g.cash.open_opportunities)})`, t.cash_cents, g.cash.paid_cents, usd)}
      ${card("Outreach touches / day", num(g.touches.today), `today · 7-day average ${num(g.touches.per_day_7d)} a day`, t.touches_per_day, g.touches.today)}
      ${card("Funding applications / week", num(g.funding.week), "funding and investor targets touched in the last 7 days", t.funding_per_week, g.funding.week)}
      ${card("Sends", num(g.sends.today), `today · ${ch} · ${num(g.sends.week)} in 7 days`, t.sends_per_day, g.sends.today)}
    </div></section>`;
  }
  const videos = d => `<section data-plan="videos"><h3>Today's videos <i>planned vs recorded vs sent</i></h3><div class="pgrid">
      ${card("Planned", num(d.videos.planned), "one-shots opened today", 0, d.videos.planned)}
      ${card("Recorded", num(d.videos.recorded), `${d.videos.planned ? num(d.videos.planned - d.videos.recorded) + " still to record of today's plan" : "takes saved today"}`, d.videos.planned, d.videos.recorded)}
      ${card("Sent", num(d.videos.sent), "one-shots a touch went out with today", d.videos.recorded, d.videos.sent)}
    </div></section>`;
  const brand = d => `<section data-plan="brand"><h3>Brand hub <i>${d.brand.ok} of ${d.brand.total} pages up</i></h3>
      ${d.brand.pages.map(p => `<div class="prow ${p.ok ? "" : "bad"}" data-probe="${p.ok ? "ok" : "fail"}"><span class="dot"></span><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url.replace(/^https?:\/\//, ""))}</a><span class="c">${p.status ?? esc(p.error || "down")}</span><span class="c">${p.ms == null ? "—" : p.ms + " ms"}</span></div>`).join("") || `<div class="empty">No pages</div>`}
    </section>`;
  const people = d => `<section data-plan="people"><h3>People <i><a href="#people" data-tab="roosts" class="underline">open the list</a></i></h3><div class="pgrid">
      ${card("Roosts", num(d.people.roosts), "replied or booked, not yet a client", 0, d.people.roosts)}
      ${card("Clients", num(d.people.clients), "customers and advocates", 0, d.people.clients)}
      ${card("Next step overdue", num(d.people.due), "people whose next step is due now", 0, d.people.due)}
    </div>
    <div style="margin-top:12px">${d.people.next.map(n => `<div class="pnext"><span title="${esc(n.name)}"><b>${esc(n.name)}</b></span><span title="${esc(n.what)}">${esc(n.what)}</span><span class="o">${esc(n.owner)}</span></div>`).join("")}</div></section>`;

  const list = () => !D ? `<div class="empty">${EE.icon("inbox")}${ERR ? "Plan numbers not reachable: " + esc(ERR) : "Measuring…"}</div>`
    : `<div class="plan">${goals(D)}${videos(D)}${brand(D)}${people(D)}</div>`;
  const barHTML = () => `<span class="inline-flex h-7 items-center gap-1.5 text-[12px] text-dim"><span class="dot-live"></span>${D ? "measured " + esc(EE.exact(D.built)) + " · " + esc(D.tz) : ERR ? "not measured" : "measuring"}</span>`;

  const onPlan = () => document.querySelector('[data-tab="plan"][aria-selected="true"]');
  async function load() {
    try { D = await fetch(EE_URL("/api/plan", Date.now()), {cache: "no-store"}).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); ERR = null; }
    catch (e) { ERR = e.message || "failed"; }
    if (onPlan()) { const l = document.getElementById("list"), b = document.getElementById("bar"); if (l) l.innerHTML = list(); if (b) b.innerHTML = barHTML(); }
  }
  // measure on entering the tab, then every 30 s while it is open
  function open() { load(); clearInterval(timer); timer = setInterval(() => { if (onPlan()) load(); }, 30000); }
  return {list, bar: barHTML, open, load};
})();
window.EEPlan = EEPlan;
