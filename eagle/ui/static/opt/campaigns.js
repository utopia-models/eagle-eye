// THE CAMPAIGN CARDS (fleet-u79fj, the owner 12-14: "For email and LinkedIn campaigns we are going to be doing way more than a couple emails so just have a component to
// show data for Utopia Email Campaign, Salesblaster Email Campaign, and LinkedIn Campaign"). Draws exactly the server's `campaigns` (eagle/server/src/campaign_data.ts):
// one aggregate per campaign type (people reached, touches sent, bounced, opened, replied, positive, last and next touch) that expands to each person and each touch,
// and the campaigns overview (GET /api/campaigns/overview: totals over 7 days and the daily series). Nothing is derived here; a number the server could not read is "—".
//   row(r)        the Leads row: one compact chip per campaign; a tap opens the people and their touches under the row
//   page(r,card)  the lead page: the three cards side by side (a campaign the lead is not in says so), each with "People and touches"
//   overview()    the top of Leads: the three campaign types over the last 7 days with a 7-bar trend
// Copied from: Outreach sequence stats (per-sequence people, delivered, bounced, opened, replied; https://support.outreach.io/hc/en-us/articles/360032539033) and
// HubSpot sequence performance (enrolled, replied, bounced, meetings per sequence, a contact table underneath; https://knowledge.hubspot.com/sequences/analyze-sequence-performance).
// Palette: Vercel Geist (tokens.css --ds-*), no gold.
const EECampaigns = (() => {
  const css = `
.cg-chips{display:flex;flex-wrap:wrap;gap:6px}
.cg-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:24px;padding:0 8px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:var(--ds-gray-alpha-100);font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-900);cursor:pointer;white-space:nowrap;overflow:hidden}
.cg-chip:hover{border-color:var(--ds-gray-alpha-500)}.cg-chip[aria-expanded=true]{border-color:var(--ds-gray-1000)}
.cg-chip>b{font-weight:600;color:var(--ds-gray-1000)}.cg-chip>span{overflow:hidden;text-overflow:ellipsis}.cg-chip .good{color:var(--ds-green-900)}.cg-chip .bad{color:var(--ds-red-900)}
.cg-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--ds-gray-600)}
.t-utopia_email .cg-dot,.cg-dot.t-utopia_email{background:var(--ds-blue-900)}.t-salesblaster_email .cg-dot,.cg-dot.t-salesblaster_email{background:var(--ds-gray-900)}.t-linkedin .cg-dot,.cg-dot.t-linkedin{background:var(--ds-purple-900)}
.cg-pop{margin-top:6px;border:1px solid var(--ds-gray-alpha-400);border-radius:8px;background:var(--ds-background-100);padding:10px 12px}
.cg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.cg-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border:1px solid var(--ds-gray-alpha-400);border-radius:10px;background:var(--ds-background-100)}
.cg-card.off{background:transparent;border-style:dashed}
.cg-head{display:flex;align-items:center;gap:8px;font:600 13px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}.cg-head em{margin-left:auto;font:500 11.5px/1 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.cg-m{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 8px}
.cg-m div{display:flex;flex-direction:column;gap:3px;min-width:0}
.cg-m span{font:500 11px/1 Geist,Inter,sans-serif;letter-spacing:.02em;color:var(--ds-gray-900)}
.cg-m b{font:600 20px/1.1 Geist,Inter,sans-serif;color:var(--ds-gray-1000);font-variant-numeric:tabular-nums}.cg-m b.na{color:var(--ds-gray-600);font-weight:500}
.cg-m b.good{color:var(--ds-green-900)}.cg-m b.bad{color:var(--ds-red-900)}
.cg-m i{font:500 11px/1.2 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.cg-foot{display:flex;flex-wrap:wrap;gap:4px 14px;padding-top:8px;border-top:1px solid var(--ds-gray-alpha-300);font:500 12px/1.3 Geist,Inter,sans-serif;color:var(--ds-gray-900)}.cg-foot b{font-weight:600;color:var(--ds-gray-1000)}
.cg-sb{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid var(--ds-gray-alpha-300);font:500 12px/1.4 Geist,Inter,sans-serif;color:var(--ds-gray-900)}.cg-sb ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}.cg-sb small{color:var(--ds-gray-700);font-size:11.5px}
.cg-open{align-self:flex-start;font:500 12px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000);text-decoration:underline;text-underline-offset:2px}
.cg-off{font:500 12.5px/1.4 Geist,Inter,sans-serif;color:var(--ds-gray-700)}
.cg-more{align-self:flex-start;height:26px;padding:0 10px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:transparent;font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-1000);cursor:pointer}
.cg-people{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.cg-people li{display:grid;grid-template-columns:minmax(0,170px) minmax(0,1fr);gap:4px 12px;padding:7px 0;border-top:1px solid var(--ds-gray-alpha-200);font:500 12.5px/1.35 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}
.cg-card .cg-people li{grid-template-columns:minmax(0,1fr)}.cg-people li:first-child{border-top:0}.cg-people li>div:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-people li small{display:block;color:var(--ds-gray-700);font-size:11.5px;overflow:hidden;text-overflow:ellipsis}
.cg-tag{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:600;background:color-mix(in srgb,var(--ds-green-700) 22%,transparent);color:var(--ds-green-900)}.cg-tag.bad{background:color-mix(in srgb,var(--ds-red-800) 20%,transparent);color:var(--ds-red-900)}
.cg-steps{display:flex;flex-wrap:wrap;gap:4px}
.cg-st{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 6px;border-radius:4px;font:500 11px/1 Geist,Inter,sans-serif;background:var(--ds-gray-alpha-200);color:var(--ds-gray-1000);white-space:nowrap}
.cg-st time{color:var(--ds-gray-900);font-variant-numeric:tabular-nums}
.cg-st.queued{background:transparent;border:1px dashed var(--ds-gray-alpha-500);color:var(--ds-gray-900)}.cg-st.at_desk{background:transparent;border:1px solid var(--ds-gray-alpha-500);color:var(--ds-gray-900)}
.cg-st.late{border-color:color-mix(in srgb,var(--ds-gray-900) 60%,transparent);color:var(--ds-gray-900)}
.cg-st.bounced,.cg-st.failed,.cg-st.refused{background:color-mix(in srgb,var(--ds-red-800) 18%,transparent);color:var(--ds-red-900)}
.cg-ov{padding:14px 24px 8px}.cg-ov>header{display:flex;align-items:baseline;gap:8px;margin-bottom:10px;font:600 13px/1 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}.cg-ov>header em{font:500 12px/1 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.cg-spark{display:flex;align-items:flex-end;gap:3px;height:34px}.cg-spark i{flex:1;min-height:2px;border-radius:2px 2px 0 0;background:var(--ds-gray-alpha-400)}.cg-spark i.last{background:var(--ds-gray-1000)}
.t-utopia_email .cg-spark i.last{background:var(--ds-blue-900)}.t-linkedin .cg-spark i.last{background:var(--ds-purple-900)}
.cg-days{display:flex;justify-content:space-between;font:500 10.5px/1 Geist,Inter,sans-serif;color:var(--ds-gray-700)}
.cg-err{font:500 12px/1.4 Geist,Inter,sans-serif;color:var(--ds-red-900)}
/* a campaign chip replaces that channel's one-line journey lane on the row (the journey events stay) */
.hrow:has([data-cg=utopia_email]) .jr-lane[data-lane=utopia_email],.hrow:has([data-cg=salesblaster_email]) .jr-lane[data-lane=salesblaster_email],.hrow:has([data-cg=linkedin]) .jr-lane[data-lane=linkedin]{display:none}
/* the lanes (12-19): Utopia email, SalesBlaster email, LinkedIn, Network map, Build; one chip each with its state, on every row and the lead page */
.ln-row{display:flex;flex-wrap:wrap;gap:6px}
.ln{display:inline-flex;align-items:center;gap:6px;max-width:min(420px,100%);height:24px;padding:0 8px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:var(--ds-gray-alpha-100);font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-900);white-space:nowrap;overflow:hidden;text-decoration:none}
button.ln{cursor:pointer}button.ln:hover,a.ln:hover{border-color:var(--ds-gray-alpha-500)}button.ln[aria-expanded=true]{border-color:var(--ds-gray-1000)}
.ln>b{font-weight:600;color:var(--ds-gray-1000)}.ln>span:last-child{overflow:hidden;text-overflow:ellipsis}
.ln-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--ds-gray-600)}
.ln.s-sent .ln-dot,.ln.s-live .ln-dot,.lnp .s-sent .ln-dot,.lnp .s-live .ln-dot{background:var(--ds-green-900)}.ln.s-queued .ln-dot,.lnp .s-queued .ln-dot{background:var(--ds-blue-900)}
.ln.s-blocked .ln-dot,.lnp .s-blocked .ln-dot{background:var(--ds-red-900)}.ln.s-none .ln-dot,.lnp .s-none .ln-dot{background:transparent;border:1px solid var(--ds-gray-600)}
.ln.s-none{background:transparent;border-style:dashed}
.lnp{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.lnp li{display:grid;grid-template-columns:minmax(0,170px) 90px minmax(0,1fr);gap:4px 12px;align-items:baseline;padding:8px 0;border-top:1px solid var(--ds-gray-alpha-200);font:500 13px/1.4 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.lnp li:first-child{border-top:0}.lnp b{display:flex;align-items:center;gap:7px;font-weight:600;color:var(--ds-gray-1000)}.lnp em{font-style:normal;font-weight:600;color:var(--ds-gray-1000)}
.lnp a{color:var(--ds-gray-1000);text-decoration:underline;text-underline-offset:2px}
.hrow:has([data-lanes]) .jr-lane[data-lane=utopia_email],.hrow:has([data-lanes]) .jr-lane[data-lane=salesblaster_email],.hrow:has([data-lanes]) .jr-lane[data-lane=linkedin]{display:none}
@media (max-width:760px){.lnp li{grid-template-columns:1fr auto}.lnp li>span:last-child{grid-column:1/-1}}
@media (max-width:900px){.cg-grid{grid-template-columns:1fr}.cg-ov{padding:12px 16px 6px}.cg-people li{grid-template-columns:1fr}}`;
  if (!document.getElementById("ee-campaigns-css")) { const s = document.createElement("style"); s.id = "ee-campaigns-css"; s.textContent = css; document.head.appendChild(s); }
  const esc = s => EE.esc(s);
  const TYPES = [["utopia_email", "Utopia email"], ["salesblaster_email", "SalesBlaster email"], ["linkedin", "LinkedIn"]];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = ts => { if (!ts) return ""; const d = new Date(ts); return d.toLocaleDateString("en-GB", {timeZone: "Africa/Cairo", day: "numeric", month: "short"}); };
  const num = v => v == null ? "—" : String(v);
  const handle = h => String(h).replace(/^https?:\/\/([a-z]+\.)?linkedin\.com\//i, "").replace(/\/$/, "");   // "https://cz.linkedin.com/in/x/" -> "in/x"
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const STATE = {sent: "", bounced: " bounced", queued: " due", at_desk: " at desk", refused: " refused", failed: " failed"};
  const late = ts => ts && Date.parse(ts) < Date.now() - 864e5 / 2;   // a queued touch half a day past its due time is overdue
  const stLabel = t => t.state === "queued" && late(t.at) ? " overdue" : (STATE[t.state] || "");
  const nextText = ts => (late(ts) ? "overdue since " : "") + day(ts);

  /** The row chip: "Utopia email  4 people · 9 sent · 1 replied · next 16 Dec". */
  function chipText(c) {
    // 12-17 (the owner: never "first touch overdue"): a first touch that is queued says when it is queued for; one past its time waits for the next send window, with the reason in the card
    if (!c.touches && !c.replied) return c.next_at ? (late(c.next_at) ? `queued · next send window (was due ${esc(day(c.next_at))})` : `queued · first touch ${esc(day(c.next_at))}`) : c.refused ? `<span class="bad">${c.refused} refused</span>, nothing sent` : "nothing sent yet";
    const bits = [plural(c.people, "person").replace("persons", "people"), `${c.touches} sent`];
    if (c.bounced) bits.push(`<span class="bad">${c.bounced} bounced</span>`);
    if (c.replied) bits.push(`<span class="good">${c.replied} replied</span>`);
    if (c.refused && c.type === "linkedin") bits.push(`<span class="bad">${c.refused} refused</span>`);
    if (c.next_at && !c.replied) bits.push("next " + esc(nextText(c.next_at)));
    else if (c.last_at) bits.push("last " + esc(day(c.last_at)));
    return bits.join(" · ");
  }
  function people(c) {
    if (!c.persons?.length) return `<div class="cg-off">No one reached yet.</div>`;
    return `<ul class="cg-people" data-cg-people>${c.persons.map(p => `<li><div title="${esc(p.handle || p.name)}">${esc(p.name || p.handle || "Unknown")}${p.replied ? `<span class="cg-tag">${p.positive ? "Positive" : "Replied"}</span>` : ""}${p.bounced ? `<span class="cg-tag bad">Bounced</span>` : ""}${p.handle && p.handle !== p.name ? `<small>${esc(handle(p.handle))}</small>` : ""}</div>
      <div class="cg-steps">${p.touches.map(t => `<span class="cg-st ${esc(t.state)}${t.state === "queued" && late(t.at) ? " late" : ""}" title="${esc(t.label + stLabel(t) + (t.note ? " · " + t.note : "") + (t.at ? " · " + EE.exact(t.at) : ""))}">${esc(t.label)}${esc(stLabel(t))}${t.at ? ` <time datetime="${esc(t.at)}">${esc(day(t.at))}</time>` : ""}</span>`).join("")}</div></li>`).join("")}</ul>`;
  }

  // the lanes (server: campaign_data.ts lanesOf). A campaign lane with people and touches is a button that opens them under the row; Build opens its /for page.
  const LSTATE = {sent: "sent", queued: "queued", waiting: "waiting", blocked: "blocked", none: "none", live: "live"};
  const safeUrl = u => /^https:\/\//.test(u || "") ? u : null;
  function laneChip(l, r) {
    const c = r.campaigns?.find(x => x.type === l.key), title = esc(l.label + ": " + l.text), inner = `<span class="ln-dot"></span><b>${esc(l.label)}</b><span>${esc(LSTATE[l.state] || l.state)} · ${esc(l.text)}</span>`;
    if (c && c.persons?.length) return `<button type="button" class="ln s-${esc(l.state)}" data-cg="${esc(l.key)}" data-lane-k="${esc(l.key)}" aria-expanded="false" title="${title}">${inner}</button>`;
    if (l.key === "build" && safeUrl(l.url)) return `<a class="ln s-${esc(l.state)}" data-lane-k="build" href="${esc(l.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="${title}">${inner}</a>`;
    return `<span class="ln s-${esc(l.state)}" data-lane-k="${esc(l.key)}" title="${title}">${inner}</span>`;
  }
  function lanesRow(r) {
    return `<div class="cg-row" data-campaigns data-lanes><div class="ln-row">${r.lanes.map(l => laneChip(l, r)).join("")}</div><div class="cg-pop" data-cg-pop hidden></div></div>`;
  }
  /** The lead page's lanes card (Overview): every lane, its state and the exact reason or next step. */
  function lanesCard(r, card) {
    if (!r.lanes?.length) return "";
    const on = r.lanes.filter(l => l.state === "sent" || l.state === "live" || l.state === "queued").length;
    return card("lanes", "send", "Campaign lanes", `${on} of ${r.lanes.length} running`, `<ul class="lnp" data-lanes-card>${r.lanes.map(l => `<li data-lane-k="${esc(l.key)}" class="s-${esc(l.state)}"><b><span class="ln-dot"></span>${esc(l.label)}</b><em>${esc(LSTATE[l.state] || l.state)}</em><span>${l.key === "build" && safeUrl(l.url) ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>` : esc(l.text)}${l.at ? ` <span class="ed-dim">${esc(day(l.at))}</span>` : ""}</span></li>`).join("")}</ul>`);
  }

  function row(r) {
    if (r.lanes?.length) return lanesRow(r);
    const C = r.campaigns;
    const W = r.campaign_why;      // a lead with no campaign touches yet still shows its concrete state: the blocker and what happens next, never a blank
    if (!C?.length) return W && (W.status || W.email?.length) ? `<div class="cg-row" data-campaigns><div class="cg-chips"><span class="cg-chip t-utopia_email" data-cg-blocked title="${esc((W.email || []).join(". "))}"><span class="cg-dot"></span><b>Utopia email</b><span>${["nocontact", "held", "excluded"].includes(W.status) ? "blocked: " + esc((W.email || [])[0] || W.status) : "waiting: " + esc((W.email || [])[0] || "nothing queued yet")}${W.next_email ? " · " + esc(W.next_email) : ""}</span></span></div></div>` : "";
    return `<div class="cg-row" data-campaigns><div class="cg-chips">${C.map(c => `<button type="button" class="cg-chip t-${esc(c.type)}" data-cg="${esc(c.type)}" aria-expanded="false" title="${esc(c.label)}: tap for each person and touch"><span class="cg-dot"></span><b>${esc(c.label)}</b><span>${chipText(c)}</span></button>`).join("")}</div><div class="cg-pop" data-cg-pop hidden></div></div>`;
  }

  function whyHTML(w, type) {
    if (!w) return `<div class="cg-off">Not in this campaign.</div>`;
    const li = type === "linkedin", rs = (li ? w.linkedin : w.email) || [], next = li ? w.next_linkedin : w.next_email;
    return `<div class="cg-off" data-cg-why>${rs.map(x => esc(x)).join(". ")}.${next ? `<br><b>${esc(next)}</b>` : ""}</div>`;
  }
  // 12-17 (the owner): the SalesBlaster email card links to the SalesBlaster dashboard (same tab, owner workspace only) and summarises the campaigns the reader
  // (eagle/hunts/salesblaster/salesblaster_reader.py, r.salesblaster) holds; a figure it does not report says why, never a number made up. Prior art: Stripe dashboard deep links.
  const SB_URL = "https://app.salesblaster.ai/utopia-models/campaigns";
  const sbLink = () => typeof EE_OWNER !== "undefined" && EE_OWNER ? `<a class="cg-open" data-sb-open href="${SB_URL}" rel="noopener">Open SalesBlaster ↗</a>` : "";
  function sbSummary(S) {
    const CS = S?.campaigns || [];
    if (!CS.length) return "";
    const why = k => CS.find(c => c[k + "_why"])?.[k + "_why"] || "not reported";
    const fig = k => CS.some(c => c[k] != null) ? CS.reduce((n, c) => n + (c[k] || 0), 0) : null;
    const li = CS.map(c => `<li><b>${esc(c.name || c.label)}</b> ${c.senders != null ? esc(c.senders + (c.senders === 1 ? " sender" : " senders")) : ""} · ${esc(c.status || "?")}</li>`).join("");
    return `<div class="cg-sb" data-sb-summary><span><b>${CS.length} SalesBlaster campaigns</b>${S.as_of ? ` <small>read ${esc(day(S.as_of))} from the SalesBlaster app</small>` : ""}</span><ul>${li}</ul><small>Sent ${fig("sent") == null ? esc(why("sent")) : esc(fig("sent"))} · Replies ${fig("replies") == null ? esc(why("replies")) : esc(fig("replies"))}</small></div>`;
  }
  function cardHTML(c, type, label, why, extra = "") {
    if (!c) return `<div class="cg-card off t-${esc(type)}" data-cg-card="${esc(type)}"><div class="cg-head"><span class="cg-dot"></span>${esc(label)}</div>${whyHTML(why, type)}${extra}</div>`;
    const m = (k, v, cls = "", why = "") => `<div><span>${esc(k)}</span><b class="${v == null ? "na" : cls}" ${why ? `title="${esc(why)}"` : ""}>${esc(num(v))}</b>${v == null && why ? `<i>${esc(why.split(":")[0])}</i>` : ""}</div>`;
    const third = c.type === "linkedin" ? m("Refused", c.refused, c.refused ? "bad" : "") : m("Opened", c.opened, "", c.opened_why || "");
    return `<div class="cg-card t-${esc(c.type)}" data-cg-card="${esc(c.type)}">
      <div class="cg-head"><span class="cg-dot"></span>${esc(c.label)}${c.type === "linkedin" && c.pending ? `<em>${esc(c.pending)} at the desk</em>` : ""}</div>
      <div class="cg-m">${m("People", c.people)}${m("Sent", c.touches)}${c.type === "linkedin" ? third : m("Bounced", c.bounced, c.bounced ? "bad" : "")}
        ${c.type === "linkedin" ? m("Replied", c.replied, c.replied ? "good" : "") : third}${c.type === "linkedin" ? m("Positive", c.positive, c.positive ? "good" : "") : m("Replied", c.replied, c.replied ? "good" : "")}${c.type === "linkedin" ? m("At desk", c.pending) : m("Positive", c.positive, c.positive ? "good" : "")}</div>
      <div class="cg-foot"><span>Last <b>${c.last_at ? esc(day(c.last_at)) : "—"}</b></span><span>Next <b>${c.replied && !c.next_at ? "paused on reply" : c.next_at ? esc(nextText(c.next_at)) : "—"}</b></span></div>
      <button type="button" class="cg-more" data-cg-more aria-expanded="false">People and touches (${c.persons?.length ?? 0})</button>
      <div data-cg-detail hidden>${people(c)}</div>${extra}</div>`;
  }

  function page(r, card) {
    const C = r.campaigns;
    if (!C) return "";
    const by = Object.fromEntries(C.map(c => [c.type, c]));
    const total = C.reduce((s, c) => s + (c.touches || 0), 0);
    return card("campaigns", "send", "Campaigns", total ? plural(total, "touch").replace("touchs", "touches") : null, `<div class="cg-grid">${TYPES.map(([t, l]) => cardHTML(by[t], t, l, r.campaign_why, t === "salesblaster_email" ? sbSummary(r.salesblaster) + sbLink() : "")).join("")}</div>`);
  }

  const DAYW = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", {weekday: "narrow"});
  function ovCard(t) {
    if (t.error && t.touches == null) return `<div class="cg-card t-${esc(t.type)}"><div class="cg-head"><span class="cg-dot"></span>${esc(t.label)}</div><div class="cg-err">${esc(t.error)}</div></div>`;
    const m = (k, v, cls = "", why = "") => `<div><span>${esc(k)}</span><b class="${v == null ? "na" : cls}" ${why ? `title="${esc(why)}"` : ""}>${esc(num(v))}</b></div>`;
    const max = Math.max(1, ...(t.daily || []).map(d => d.sent));
    const spark = t.daily?.length ? `<div class="cg-spark" title="Sent per day">${t.daily.map((d, i) => `<i class="${i === t.daily.length - 1 ? "last" : ""}" style="height:${Math.max(4, Math.round(100 * d.sent / max))}%" title="${esc(day(d.day + "T12:00:00Z"))}: ${d.sent} sent"></i>`).join("")}</div><div class="cg-days">${t.daily.map(d => `<span>${esc(DAYW(d.day))}</span>`).join("")}</div>`
      : `<div class="cg-off">${esc(t.daily_why || "No daily series")}</div>`;
    const third = t.type === "linkedin" ? m("Refused", t.refused, t.refused ? "bad" : "") : m("Opened", t.opened, "", t.opened_why || "");
    return `<div class="cg-card t-${esc(t.type)}" data-cg-ov="${esc(t.type)}"><div class="cg-head"><span class="cg-dot"></span>${esc(t.label)}${t.companies != null ? `<em>${esc(plural(t.companies, "company").replace("companys", "companies"))}</em>` : ""}</div>
      <div class="cg-m">${m("People", t.people)}${m("Sent", t.touches)}${t.type === "linkedin" ? third : m("Bounced", t.bounced, t.bounced ? "bad" : "")}${t.type === "linkedin" ? m("Replied", t.replied, t.replied ? "good" : "") : third}${t.type === "linkedin" ? m("Positive", t.positive, t.positive ? "good" : "") : m("Replied", t.replied, t.replied ? "good" : "")}${t.type === "linkedin" ? m("At desk", t.pending) : m("Positive", t.positive, t.positive ? "good" : "")}</div>
      ${spark}</div>`;
  }
  let OV, OV_AT = 0;
  function load() {
    if (Date.now() - OV_AT < 60_000 && OV !== undefined) return;
    OV_AT = Date.now();
    fetch(EE_URL("/api/campaigns/overview", "_=" + Date.now()), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null).then(d => {
      OV = d; document.querySelectorAll("[data-cg-overview]").forEach(el => { el.outerHTML = overview(); });
    });
  }
  /** The top of Leads: the three campaign types over the last 7 days. */
  function overview() {
    load();
    const body = OV === undefined ? `<div class="cg-off">Reading the campaigns…</div>` : !Array.isArray(OV?.types) ? `<div class="cg-err">Campaigns unavailable: the overview could not be read</div>`
      : `<div class="cg-grid">${OV.types.map(ovCard).join("")}</div>`;
    return `<section class="cg-ov" data-cg-overview><header>Campaigns<em>last ${esc(OV?.days ?? 7)} days</em></header>${body}</section>`;
  }

  document.addEventListener("click", e => {
    const chip = e.target.closest("[data-cg]");
    if (chip) {
      const box = chip.closest("[data-campaigns]"), pop = box.querySelector("[data-cg-pop]"), open = chip.getAttribute("aria-expanded") === "true";
      box.querySelectorAll("[data-cg]").forEach(b => b.setAttribute("aria-expanded", "false"));
      const r = _rows.get(chip.closest("[data-row]")?.dataset.row);
      const c = r?.campaigns?.find(x => x.type === chip.dataset.cg);
      if (open || !c) { pop.hidden = true; return; }
      chip.setAttribute("aria-expanded", "true"); pop.innerHTML = people(c); pop.hidden = false; return;
    }
    const more = e.target.closest("[data-cg-more]");
    if (more) { const d = more.parentElement.querySelector("[data-cg-detail]"), o = more.getAttribute("aria-expanded") === "true"; d.hidden = o; more.setAttribute("aria-expanded", String(!o)); }
  });
  const _rows = new Map();
  /** row() is called with each row: keep it so a chip tap can draw the people without another read. */
  const rowKeep = r => { if (r?.id && r.campaigns) _rows.set(r.id, r); return row(r); };
  return {row: rowKeep, page, overview, people, lanesCard, _rows};
})();
window.EECampaigns = EECampaigns;
