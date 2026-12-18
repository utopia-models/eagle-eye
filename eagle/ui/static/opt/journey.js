// THE LEAD'S JOURNEY (fleet-y9ndz, the owner 12-14 ~09:05Z: "bring the timeline back ... more components than just contacted ... applied, email campaign, LinkedIn campaign,
// Sales Blaster email campaign, Utopia email campaign"). Draws exactly the server's `journey` (eagle/server/src/journey.ts): the stage on a ten-rung ladder, one lane per
// channel the lead is in (Application, Utopia email, SalesBlaster email, LinkedIn, Upwork, Calls) with its progress, and the dated events, each tagged with its channel
// and campaign. Nothing is derived here.
// Copied from: Close's lead page (lead status + one activity feed filterable by channel, https://help.close.com/docs/lead-page) and HubSpot's record timeline with the
// enrolled sequence and step on the record (https://knowledge.hubspot.com/records/view-and-filter-activities-on-a-record-timeline). Palette: Vercel Geist (tokens.css --ds-*), no gold.
const EEJourney = (() => {
  const css = `
.jr{display:flex;flex-direction:column;gap:6px;min-width:0}
.jr-lanes{display:flex;flex-wrap:wrap;gap:6px}
.jr-lane{display:inline-flex;align-items:center;gap:6px;max-width:min(560px,100%);height:24px;padding:0 8px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-1000);background:var(--ds-gray-alpha-100);white-space:nowrap;overflow:hidden}
.jr-lane>b{font-weight:600}.jr-lane>span{color:var(--ds-gray-900);overflow:hidden;text-overflow:ellipsis}
.jr-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--ds-gray-600)}
.jr-lane.failed{border-color:color-mix(in srgb,var(--ds-red-800) 50%,transparent)}.jr-lane.failed>span{color:var(--ds-red-900)}
.jr-lane.stopped>span{color:var(--ds-gray-700)}
.ch-application .jr-dot,.jr-dot.ch-application{background:var(--ds-gray-1000)}
.ch-utopia_email .jr-dot,.jr-dot.ch-utopia_email{background:var(--ds-blue-900)}
.ch-salesblaster_email .jr-dot,.jr-dot.ch-salesblaster_email{background:var(--ds-gray-900)}
.ch-linkedin .jr-dot,.jr-dot.ch-linkedin{background:var(--ds-purple-900)}
.ch-upwork .jr-dot,.jr-dot.ch-upwork{background:var(--ds-green-900)}
.ch-call .jr-dot,.jr-dot.ch-call,.ch-outcome .jr-dot,.jr-dot.ch-outcome{background:var(--ds-green-700)}
.ch-page .jr-dot,.jr-dot.ch-page,.ch-lead .jr-dot,.jr-dot.ch-lead{background:var(--ds-gray-600)}
.jr-stage{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;font:600 12px/1 Geist,Inter,sans-serif;background:var(--ds-gray-alpha-200);color:var(--ds-gray-1000)}
.jr-stage.s-contacted,.jr-stage.s-applied,.jr-stage.s-opened{background:color-mix(in srgb,var(--ds-blue-700) 22%,transparent);color:var(--ds-blue-900)}
.jr-stage.s-replied,.jr-stage.s-call,.jr-stage.s-interview,.jr-stage.s-offer,.jr-stage.s-hired,.jr-stage.s-paid{background:color-mix(in srgb,var(--ds-green-700) 22%,transparent);color:var(--ds-green-900)}
.jr-stage.s-stopped{background:color-mix(in srgb,var(--ds-red-800) 20%,transparent);color:var(--ds-red-900)}
.jr-strip{display:flex;flex-wrap:wrap;align-items:center;gap:4px 0;font:500 11.5px/1.3 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.jr-ev{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.jr-ev time{color:var(--ds-gray-700);font-variant-numeric:tabular-nums}
.jr-ev.failed{color:var(--ds-red-900)}
.jr-sep{width:14px;height:1px;margin:0 6px;background:var(--ds-gray-500)}
.hrow:has([data-journey]) [data-sb-enrolled]{display:none}
.hrow:has([data-journey-stage]) [data-status-line]{display:none}
/* the lead page */
.jp-ladder{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:3px;margin:2px 0 4px}
.jp-ladder>i{height:4px;border-radius:2px;background:var(--ds-gray-alpha-300)}.jp-ladder>i.on{background:var(--ds-gray-1000)}
.jp-ladder.s-stopped>i.on{background:var(--ds-red-800)}
.jp-names{display:flex;justify-content:space-between;font:500 11px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-700);margin-bottom:12px}
.jp-lanes{display:flex;flex-direction:column;gap:8px;font:500 13px/1.4 Geist,Inter,sans-serif;margin-bottom:14px}
.jp-lane{display:flex;align-items:baseline;gap:6px 14px}
.jp-lane>b{flex:0 0 150px;display:flex;align-items:center;gap:7px;font-weight:600;color:var(--ds-gray-1000)}.jp-lane>span{flex:1 1 auto;color:var(--ds-gray-900);min-width:0;overflow-wrap:anywhere}
.jp-lane>em{font-style:normal;color:var(--ds-gray-700);font-size:12px;white-space:nowrap}
.jp-lane>span.failed{color:var(--ds-red-900)}
.jp-filter{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.jp-filter button{height:26px;padding:0 10px;border:1px solid var(--ds-gray-alpha-400);border-radius:999px;background:transparent;color:var(--ds-gray-900);font:500 12px/1 Geist,Inter,sans-serif;cursor:pointer}
.jp-filter button[aria-pressed=true]{background:var(--ds-gray-1000);border-color:var(--ds-gray-1000);color:var(--ds-background-100)}
.jp-feed{list-style:none;margin:0;padding:0;position:relative}
.jp-feed:before{content:"";position:absolute;left:3px;top:8px;bottom:8px;width:1px;background:var(--ds-gray-alpha-400)}
.jp-feed li{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:7px 0 7px 20px;font:500 13px/1.4 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}
.jp-feed li .jr-dot{position:absolute;left:0;top:13px}
.jp-feed li small{grid-column:1/-1;color:var(--ds-gray-900);font-size:12px}
.jp-feed li time{color:var(--ds-gray-700);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.jp-feed li .cmp{margin-left:6px;padding:1px 6px;border-radius:4px;background:var(--ds-gray-alpha-200);color:var(--ds-gray-900);font-size:11px;font-weight:600}
.jp-feed li.failed>span{color:var(--ds-red-900)}
@media (max-width:760px){.jp-lane{flex-wrap:wrap}.jp-lane>b{flex:1 1 auto}.jp-lane>span{order:3;flex-basis:100%;margin-top:-4px}.jp-names>span:not(:first-child):not(:last-child){display:none}}`;
  if (!document.getElementById("ee-journey-css")) { const s = document.createElement("style"); s.id = "ee-journey-css"; s.textContent = css; document.head.appendChild(s); }
  const esc = s => EE.esc(s), at = ts => ts ? EE.cairoAt(ts) : "";
  const CH = {lead: "Lead", page: "Page", application: "Application", utopia_email: "Utopia email", salesblaster_email: "SalesBlaster email", linkedin: "LinkedIn", upwork: "Upwork", call: "Call", outcome: "Reply"};
  const STAGES = ["Lead", "Applied", "Contacted", "Opened", "Replied", "Call booked", "Interview", "Offer", "Hired", "Paid"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const short = l => String(l.progress || "").replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (m, y, mo, d) => Number(d) + " " + MON[Number(mo) - 1]);
  const evLabel = e => e.channel === "utopia_email" || e.channel === "salesblaster_email" ? `${e.label} (${e.campaign === "SalesBlaster email" ? "SalesBlaster" : "Utopia"})` : e.label;

  /** The Leads row: the stage (past Lead), one chip per channel lane, then the last five dated events as a strip. */
  function row(r) {
    const J = r.journey;
    if (!J || (!J.lanes.length && J.events.length < 2)) return "";
    const showStage = J.stage.key !== "lead";
    const stage = showStage ? `<span class="jr-stage s-${esc(J.stage.key)}" data-journey-stage="${esc(J.stage.key)}" title="Stage ${J.stage.rung + 1} of ${J.stage.of}">${esc(J.stage.label)}</span>` : "";
    const lanes = J.lanes.map(l => `<span class="jr-lane ch-${esc(l.channel)} ${esc(l.state)}" data-lane="${esc(l.channel)}" title="${esc(l.label + ": " + l.progress)}"><span class="jr-dot"></span><b>${esc(l.label)}</b><span>${esc(short(l))}</span></span>`).join("");
    const E = J.events.slice(-5);
    const strip = E.length ? `<div class="jr-strip" data-journey-strip>${E.map((e, i) => (i ? '<span class="jr-sep"></span>' : "")
      + `<span class="jr-ev ${esc(e.state)}" data-ev="${esc(e.key)}" title="${esc(evLabel(e) + (e.note ? " · " + e.note : ""))} ${esc(EE.exact(e.at))}"><span class="jr-dot ch-${esc(e.channel)}"></span>${esc(evLabel(e))} <time datetime="${esc(e.at)}">${esc(at(e.at))}</time></span>`).join("")}</div>` : "";
    return `<div class="jr" data-journey>${stage || lanes ? `<div class="jr-lanes">${stage}${lanes}</div>` : ""}${strip}</div>`;
  }

  /** The lead page's Journey card: the ladder, the lanes, and the full timeline with a channel filter (Close's activity filter). */
  function page(r, card) {
    const J = r.journey;
    if (!J) return "";
    const ladder = `<div class="jp-ladder s-${esc(J.stage.key)}" aria-label="Stage ${esc(J.stage.label)}">${STAGES.map((s, i) => `<i class="${i <= J.stage.rung ? "on" : ""}" title="${esc(s)}"></i>`).join("")}</div>
      <div class="jp-names"><span>Lead</span>${STAGES.slice(1, -1).map(s => `<span>${esc(s)}</span>`).join("")}<span>Paid</span></div>`;
    const lanes = J.lanes.length ? `<div class="jp-lanes" data-journey-lanes>${J.lanes.map(l => `<div class="jp-lane" data-lane="${esc(l.channel)}"><b class="ch-${esc(l.channel)}"><span class="jr-dot"></span>${esc(l.label)}</b><span class="${esc(l.state)}">${esc(short(l))}</span><em>${l.last_at ? esc(at(l.last_at)) : l.next_due ? "due " + esc(at(l.next_due)) : ""}</em></div>`).join("")}</div>` : "";
    const chans = [...new Set(J.events.map(e => e.channel))];
    const filter = chans.length > 2 ? `<div class="jp-filter" data-journey-filter><button type="button" data-jf="" aria-pressed="true">All</button>${chans.map(c => `<button type="button" data-jf="${esc(c)}" aria-pressed="false">${esc(CH[c] || c)}</button>`).join("")}</div>` : "";
    const feed = J.events.length ? `<ol class="jp-feed" data-journey-feed>${J.events.slice().reverse().map(e => `<li class="${esc(e.state)}" data-ch="${esc(e.channel)}"><span class="jr-dot ch-${esc(e.channel)}"></span><span>${esc(e.label)}${e.campaign ? `<span class="cmp">${esc(e.campaign)}</span>` : ""}${e.who ? ` · ${esc(e.who)}` : ""}</span><time datetime="${esc(e.at)}" title="${esc(EE.exact(e.at))}">${esc(at(e.at))}</time>${e.note ? `<small>${esc(e.note)}</small>` : ""}</li>`).join("")}</ol>` : `<div class="ed-dim">No dated events yet.</div>`;
    return card("journey", "log", "Journey", J.stage.label, ladder + lanes + filter + feed);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-jf]"); if (!b) return;
    const box = b.closest("[data-card=journey]") || document, v = b.dataset.jf;
    box.querySelectorAll("[data-jf]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    box.querySelectorAll("[data-journey-feed] li").forEach(li => { li.hidden = !!v && li.dataset.ch !== v; });
  });
  return {row, page};
})();
window.EEJourney = EEJourney;
