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
@media (max-width:900px){.cg-grid{grid-template-columns:1fr}.cg-ov{padding:12px 16px 6px}.cg-people li{grid-template-columns:1fr}}
/* THE STRIP (the owner 12-20): 4 campaign cards over all leads; a card or a count filters the list. Copied from the Outreach / Apollo sequences overview, Geist tokens. */
.cs{padding:14px 24px 10px;display:flex;flex-direction:column;gap:10px}
.cs-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;font:600 13px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}
.cs-top em{font:500 12px/1.2 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-900)}.cs-top em b{color:var(--ds-gray-1000);font-weight:600}
.cs-on{margin-left:auto;display:inline-flex;align-items:center;gap:8px;font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.cs-on button{height:24px;padding:0 8px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:transparent;color:var(--ds-gray-1000);font:500 12px/1 Geist,Inter,sans-serif;cursor:pointer}
.cs-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.cs-card{display:flex;flex-direction:column;gap:6px;min-width:0;padding:12px;border:1px solid var(--ds-gray-alpha-400);border-radius:10px;background:var(--ds-background-100)}
.cs-card.on{border-color:var(--ds-gray-1000);box-shadow:0 0 0 1px var(--ds-gray-1000)}
.cs-h{display:flex;align-items:center;gap:8px;padding:0;border:0;background:none;text-align:left;font:600 13px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000);cursor:pointer}
.cs-h em{margin-left:auto;font:500 11.5px/1 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.cs-k{display:grid;grid-template-columns:auto 1fr auto;align-items:baseline;gap:2px 8px;width:100%;padding:4px 6px;margin:0 -6px;border:0;border-radius:6px;background:none;text-align:left;cursor:pointer;font:500 12.5px/1.3 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.cs-k:hover{background:var(--ds-gray-alpha-100)}.cs-k.on{background:var(--ds-gray-alpha-200)}
.cs-k b{font:600 15px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000);font-variant-numeric:tabular-nums;text-align:right}.cs-k small{grid-column:2/4;font-size:11.5px;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cs-k.k-replied b{color:var(--ds-green-900)}.cs-k.k-blocked b{color:var(--ds-red-900)}
.cs-k i{width:8px;height:8px;border-radius:50%;align-self:center}
.cs-k.k-sent i,.cs-k.k-replied i{background:var(--ds-green-900)}.cs-k.k-queued i,.cs-k.k-waiting i{background:linear-gradient(90deg,var(--ds-blue-900) 50%,transparent 50%);border:1px solid var(--ds-blue-900)}.cs-k.k-blocked i{border:1px solid var(--ds-red-900)}
.dt-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font:500 12px/1.3 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.dt-dots{display:inline-flex;align-items:center;gap:6px}
.dt{position:relative;width:12px;height:12px;padding:0;border-radius:50%;border:1.5px solid var(--ds-gray-700);background:transparent;cursor:pointer}
.dt.s-sent,.dt.s-replied{background:var(--ds-green-900);border-color:var(--ds-green-900)}
.dt.s-queued,.dt.s-waiting{background:linear-gradient(90deg,var(--ds-blue-900) 50%,transparent 50%);border-color:var(--ds-blue-900)}
.dt.s-blocked{border-color:var(--ds-red-900)}
.dt-rep{font-weight:600;color:var(--ds-green-900)}.dt-blk{color:var(--ds-red-900)}
.dt-pop{flex-basis:100%;padding:6px 8px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:var(--ds-background-100);color:var(--ds-gray-1000)}
/* THE THREE PARTS (the owner 12-20): every job lead shows Auto-Apply, Direct Outreach (its 4 campaign dots inside) and Personalized URL, each with its real state */
.pt-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 6px;font:500 12px/1.3 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.pt{display:inline-flex;align-items:center;gap:6px;max-width:min(360px,100%);height:26px;padding:0 9px;border:1px solid var(--ds-gray-alpha-400);border-radius:6px;background:var(--ds-gray-alpha-100);font:500 12px/1 Geist,Inter,sans-serif;color:var(--ds-gray-900);white-space:nowrap;overflow:hidden;text-decoration:none}
.pt>b{font-weight:600;color:var(--ds-gray-1000)}.pt>span:last-child{overflow:hidden;text-overflow:ellipsis}
a.pt:hover{border-color:var(--ds-gray-alpha-500)}
.pt .pt-st{width:8px;height:8px;border-radius:50%;flex:none;border:1.5px solid var(--ds-gray-700);background:transparent}
.pt.s-sent .pt-st,.pt.s-replied .pt-st,.pt.s-live .pt-st{background:var(--ds-green-900);border-color:var(--ds-green-900)}
.pt.s-queued .pt-st,.pt.s-waiting .pt-st{background:linear-gradient(90deg,var(--ds-blue-900) 50%,transparent 50%);border-color:var(--ds-blue-900)}
.pt.s-blocked .pt-st{border-color:var(--ds-red-900)}.pt.s-replied>span:last-child{color:var(--ds-green-900);font-weight:600}
.pt.s-off{background:transparent;border-style:dashed;color:var(--ds-gray-700)}.pt.s-off>b{color:var(--ds-gray-800)}
.pt .dt{width:10px;height:10px}.pt .dt-dots{gap:4px}
@media (max-width:640px){.pt{max-width:100%}}
/* the lead page's 4 campaign timelines (the owner 12-20): one lane each, every touch dated, the text on tap, replies inline, what's next */
.tl4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.tl4-l{display:flex;flex-direction:column;gap:6px;min-width:0;padding:12px;border:1px solid var(--ds-gray-alpha-400);border-radius:10px;background:var(--ds-background-100)}
.tl4-h{display:flex;align-items:center;gap:7px;font:600 13px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}.tl4-h em{margin-left:auto;font:500 11.5px/1 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700)}
.tl4-ev{display:block;width:100%;padding:6px 0 6px 12px;border:0;border-left:2px solid var(--ds-gray-alpha-400);background:none;text-align:left;cursor:pointer;font:500 12.5px/1.35 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}
.tl4-ev time{display:block;font-size:11.5px;color:var(--ds-gray-700)}.tl4-ev small{display:block;font-size:11.5px;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl4-ev.rep{border-left-color:var(--ds-green-900)}.tl4-ev.rep b{color:var(--ds-green-900)}.tl4-ev.bad{border-left-color:var(--ds-red-900)}.tl4-ev.q{border-left-style:dashed}
.tl4-txt{margin:2px 0 4px 12px;padding:8px;border-radius:6px;background:var(--ds-gray-alpha-100);font:400 12.5px/1.45 Geist,Inter,sans-serif;color:var(--ds-gray-1000);white-space:pre-wrap;word-break:break-word}
.tl4-next{margin-top:auto;padding-top:8px;border-top:1px solid var(--ds-gray-alpha-300);font:500 12.5px/1.35 Geist,Inter,sans-serif;color:var(--ds-gray-900)}.tl4-next b{color:var(--ds-gray-1000)}
@media (max-width:1100px){.tl4{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:640px){.tl4{grid-template-columns:1fr}}
/* the inbox (the owner 12-20): every campaign reply, newest first, above the cards */
.ib{display:flex;flex-direction:column;gap:6px}.ib-h{font:600 13px/1.2 Geist,Inter,sans-serif;color:var(--ds-gray-1000)}.ib-h em{font:500 12px/1 Geist,Inter,sans-serif;font-style:normal;color:var(--ds-gray-700);margin-left:6px}
.ib-row{display:flex;gap:10px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}
.ib-it{flex:0 0 300px;display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid var(--ds-gray-alpha-400);border-radius:10px;background:var(--ds-background-100);text-align:left;cursor:pointer;font:500 12.5px/1.35 Geist,Inter,sans-serif;color:var(--ds-gray-900)}
.ib-it.pos{border-color:var(--ds-green-900)}.ib-it b{color:var(--ds-gray-1000)}.ib-it time{margin-left:auto;font-size:11.5px;color:var(--ds-gray-700)}
.ib-it p{margin:0;color:var(--ds-gray-1000);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.ib-it small{color:var(--ds-gray-700)}
.ib-it small.ib-ok{color:var(--ds-green-900);font-weight:600}
.ib-dr{display:block;padding:6px 8px;border-radius:6px;background:var(--ds-gray-alpha-100);color:var(--ds-gray-1000);font:400 12px/1.4 Geist,Inter,sans-serif;white-space:normal}.ib-dr b{font-weight:600;color:var(--ds-green-900);margin-right:4px}.ib-dr.open{white-space:pre-wrap}
.ib-tag{font-size:11px;font-weight:600;padding:1px 6px;border-radius:4px;background:var(--ds-gray-alpha-200);color:var(--ds-gray-1000)}.ib-it.pos .ib-tag{background:color-mix(in srgb,var(--ds-green-700) 22%,transparent);color:var(--ds-green-900)}
@media (max-width:900px){.cs{padding:12px 16px 8px}.cs-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.cs-card{padding:10px}.cs-k small{display:none}}`;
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
    return card("lanes", "send", "Auto-Apply, Direct Outreach, Personalized URL", `${on} of ${r.lanes.length} running`, `<ul class="lnp" data-lanes-card>${r.lanes.map(l => `<li data-lane-k="${esc(l.key)}" class="s-${esc(l.state)}"><b><span class="ln-dot"></span>${esc(l.label)}</b><em>${esc(LSTATE[l.state] || l.state)}</em><span>${l.key === "build" && safeUrl(l.url) ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>` : esc(l.text)}${l.at ? ` <span class="ed-dim">${esc(day(l.at))}</span>` : ""}</span></li>`).join("")}</ul>`);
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
    return card("campaigns", "send", "Direct Outreach: people and touches", total ? plural(total, "touch").replace("touchs", "touches") : null, `<div class="cg-grid">${TYPES.map(([t, l]) => cardHTML(by[t], t, l, r.campaign_why, t === "salesblaster_email" ? sbSummary(r.salesblaster) + sbLink() : "")).join("")}</div>`);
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
    const body = OV === undefined ? `<div class="cg-off">Reading Direct Outreach…</div>` : !Array.isArray(OV?.types) ? `<div class="cg-err">Direct Outreach unavailable: the overview could not be read</div>`
      : `<div class="cg-grid">${OV.types.map(ovCard).join("")}</div>`;
    return `<section class="cg-ov" data-cg-overview><header>Direct Outreach<em>last ${esc(OV?.days ?? 7)} days</em></header>${body}</section>`;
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

  // ---- THE STRIP (the owner 12-20): GET /api/campaigns/strip; 4 cards, each state count across ALL leads; tap a card (or a count) filters the list (?lane=key:state)
  let ST, ST_AT = 0;
  const STATES = [["sent", "Sent"], ["queued", "Queued"], ["waiting", "Waiting"], ["blocked", "Blocked"], ["replied", "Replied"]];
  const lane = () => (EE.F && EE.F.lane) || "";
  function stripLoad(force) {
    if (!force && Date.now() - ST_AT < 60_000 && ST !== undefined) return;
    ST_AT = Date.now();
    fetch(EE_URL("/api/campaigns/strip", "_=" + Date.now()), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null).then(d => {
      ST = d; document.querySelectorAll("[data-cs]").forEach(el => { el.outerHTML = strip(); });
    });
  }
  const agoText = ts => { const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000)); return m < 60 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; };
  const cairoT = ts => new Date(ts).toLocaleString("en-GB", {timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false});
  function appsLine(a) {
    if (!a) return "";
    return `<em data-cs-apps>Last applied <b>${a.last_at ? esc(cairoT(a.last_at)) + "</b> · " + esc(agoText(a.last_at)) : "—</b>"} · <b>${esc(a.today)}</b> today · ${esc(a.day24)} in 24 h</em>`;
  }
  function stripCard(c) {
    const on = lane(), cardOn = on.startsWith(c.key + ":");
    const reason = st => { const w = st === "waiting" ? c.waiting_why : st === "blocked" ? c.blocked_why : null; return w && w.length ? `<small title="${esc(w.map(x => x.n + " " + x.why).join("\n"))}">${esc(w[0].why)}${w.length > 1 ? ` +${w.length - 1}` : ""}</small>` : ""; };
    return `<div class="cs-card t-${esc(c.key)}${cardOn ? " on" : ""}" data-cs-card="${esc(c.key)}">
      <button type="button" class="cs-h" data-cs-lane="${esc(c.key)}:all" title="Show every lead in Direct Outreach: ${esc(c.label)}"><span class="ln-dot"></span>${esc(c.label)}<em>${esc(c.companies)} cos</em></button>
      ${STATES.map(([k, l]) => `<button type="button" class="cs-k k-${k}${on === c.key + ":" + k ? " on" : ""}" data-cs-lane="${esc(c.key)}:${k}"><span style="display:flex;align-items:center;gap:6px"><i></i>${l}</span><span></span><b>${esc(c.counts?.[k] ?? "—")}</b>${reason(k)}</button>`).join("")}
    </div>`;
  }
  /** The top of Leads: Auto-Apply (the last-applied line), Personalized URL (live count), Direct Outreach (the 4 campaigns over all leads), the active filter. */
  function strip() {
    stripLoad();
    const on = lane(), [lk, ls] = on.split(":"), lab = ST?.cards?.find(c => c.key === lk)?.label || lk;
    const body = ST === undefined ? `<div class="cg-off">Reading Direct Outreach…</div>` : !Array.isArray(ST?.cards) ? `<div class="cg-err">Direct Outreach unavailable: the strip could not be read</div>`
      : `<div class="cs-grid">${ST.cards.map(stripCard).join("")}</div>`;
    const pu = ST && ST.personalized_urls != null ? `<span class="cs-top" data-cs-urls>Personalized URL <em><b>${esc(ST.personalized_urls)}</b> live of ${esc(ST.companies)} companies</em></span>` : "";
    return `<section class="cs" data-cs>${inbox()}<div class="cs-top" data-cs-parts><span class="cs-top">Auto-Apply ${appsLine(ST?.applications) || "<em>—</em>"}</span>${pu}</div><div class="cs-top">Direct Outreach <em>the 4 hiring-team campaigns</em>${on ? `<span class="cs-on" data-cs-active>Showing ${esc(lab)} · ${esc(ls === "all" ? "all" : ls)}<button type="button" data-cs-lane="">Clear</button></span>` : ""}</div>${body}</section>`;
  }
  /** The row's 4 dots (the owner 12-20): filled = sent/replied, half = queued/waiting, empty = blocked; a tap shows the state and reason. */
  function dots(r) {
    if (!r.dots?.length) return "";
    const ut = r.dots.find(d => d.key === "utopia_email"), applied = r.outcome && ["submitted", "sent", "replied"].includes(r.outcome.key) && r.outcome.at ? r.outcome.at : null;
    const bits = [`<span class="dt-dots">${r.dots.map(d => `<button type="button" class="dt s-${esc(d.state)}" data-dt="${esc(d.key)}" title="${esc(d.label + ": " + d.state + " · " + d.why)}" aria-label="${esc(d.label + ": " + d.state + ", " + d.why)}"></button>`).join("")}</span>`];
    if (applied) bits.push(`<span>applied ${esc(day(applied))}</span>`);
    if (r.replied_at) bits.push(`<span class="dt-rep">replied!</span>`);
    else if (r.last_touch) bits.push(`<span>last touch ${esc(agoText(r.last_touch))}</span>`);
    if (!r.replied_at && ut && ut.state === "blocked") bits.push(`<span class="dt-blk">blocked: ${esc(ut.why.toLowerCase())}</span>`);
    return `<div class="dt-row" data-dots>${bits.join("")}<div class="dt-pop" data-dt-pop hidden></div></div>`;
  }
  /** The three parts (the owner 12-20; server: service_parts.ts): Auto-Apply, Direct Outreach with its 4 dots, Personalized URL (a link when live); then replied / last touch. */
  function parts(r) {
    if (!r.parts?.length) return "";
    const chip = p => {
      const inner = p.key === "direct_outreach" && p.dots?.length
        ? `<span class="pt-st"></span><b>${esc(p.label)}</b><span class="dt-dots">${p.dots.map(d => `<button type="button" class="dt s-${esc(d.state)}" data-dt="${esc(d.key)}" title="${esc(d.label + ": " + d.state + " · " + d.why)}" aria-label="${esc(d.label + ": " + d.state + ", " + d.why)}"></button>`).join("")}</span><span>${esc(p.why)}</span>`
        : `<span class="pt-st"></span><b>${esc(p.label)}</b><span>${esc(p.why)}</span>`;
      const cls = `pt s-${esc(p.state)}`, t = esc(p.label + ": " + p.why);
      if (p.key === "personalized_url" && p.url && /^https:\/\//.test(p.url)) return `<a class="${cls}" data-part="${esc(p.key)}" href="${esc(p.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="${t}">${inner}</a>`;
      return `<span class="${cls}" data-part="${esc(p.key)}" title="${t}">${inner}</span>`;
    };
    const tail = [];
    if (r.replied_at) tail.push(`<span class="dt-rep">replied!</span>`);
    else if (r.last_touch) tail.push(`<span>last touch ${esc(agoText(r.last_touch))}</span>`);
    return `<div class="pt-row" data-parts data-dots>${r.parts.map(chip).join("")}${tail.join("")}<div class="dt-pop" data-dt-pop hidden></div></div>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-cs-lane]");
    if (b) { e.preventDefault(); e.stopPropagation(); const v = b.dataset.csLane; EE.F.lane = v && v !== lane() ? v : null; document.querySelectorAll("[data-cs]").forEach(el => { el.outerHTML = strip(); }); if (window.APP?.reload) APP.reload(true); window.scrollTo({top: 0}); return; }
    const d = e.target.closest("[data-dt]");
    if (d) { e.preventDefault(); e.stopPropagation(); const box = d.closest("[data-dots]"), pop = box.querySelector("[data-dt-pop]"), t = d.getAttribute("title"); pop.hidden = !pop.hidden && pop.textContent === t; pop.textContent = t; }
  }, true);

  // ---- the lead page: the 4 campaign timelines (the owner 12-20): every touch with its date (E1/E2/E3, connect, referral ask), the exact text on tap, replies inline,
  // what is next with its date. Data: r.campaigns (people and touches, campaign_data.ts), r.dots (state + reason, campaign_strip.ts), r.lanes (network map person).
  const SHORT = {e1: "E1", e2: "E2", e3: "E3", li_connect: "Connect", li_dm: "Message", li_follow1: "Follow-up 1", li_follow2: "Follow-up 2"};
  const addDays = (ts, n) => new Date(Date.parse(ts) + n * 864e5).toISOString();
  function nextOf(key, c, dot, r) {
    if (dot?.state === "replied") return "Paused: they replied";
    if (c?.next_at) { const q = c.persons.flatMap(p => p.touches).find(t => t.state === "queued" && t.at === c.next_at); return `${q ? (SHORT[q.step] || q.label) : "Next touch"} ${late(c.next_at) ? "overdue since" : "due"} ${day(c.next_at)}`; }
    if (key === "utopia_email" && c) {
      const ts = c.persons.flatMap(p => p.touches).filter(t => t.state === "sent" && t.at), e1 = ts.filter(t => t.step === "e1").map(t => t.at).sort()[0], has = k => ts.some(t => t.step === k);
      if (e1 && !has("e2")) return `E2 due ${day(addDays(e1, 3))}`;
      if (e1 && !has("e3")) return `E3 due ${day(addDays(e1, 7))}`;
      if (e1) return "Sequence complete";
    }
    if (key === "linkedin" && dot?.why === "LinkedIn daily cap") return `At the daily cap, queued for ${day(addDays(new Date().toISOString(), 1))}`;
    if (key === "network_map") { const l = r.lanes?.find(x => x.key === "network_map"); return l ? l.text : dot?.why || ""; }
    return dot ? `${dot.state[0].toUpperCase() + dot.state.slice(1)}: ${dot.why}` : "Not in this campaign";
  }
  function timelineOf(key, label, r) {
    const c = r.campaigns?.find(x => x.type === key), dot = r.dots?.find(d => d.key === key);
    const ev = [];
    for (const p of c?.persons || []) {
      for (const t of p.touches) ev.push({at: t.at, cls: t.state === "queued" || t.state === "at_desk" ? "q" : ["bounced", "refused", "failed"].includes(t.state) ? "bad" : "", title: `${SHORT[t.step] || t.label}${t.state !== "sent" ? " · " + (STATE[t.state] || t.state).trim() : ""}`, who: p.name, text: t.text || t.note || ""});
      for (const x of p.replies || []) ev.push({at: x.at, cls: "rep", title: "Reply", who: p.name, text: x.text || ""});
      if (p.replied && !(p.replies || []).length) ev.push({at: null, cls: "rep", title: "Reply", who: p.name, text: ""});
    }
    if (key === "network_map") { const l = r.lanes?.find(x => x.key === "network_map"); if (l && (l.state === "sent" || l.state === "queued")) ev.push({at: l.at || null, cls: l.state === "queued" ? "q" : "", title: "Referral ask", who: "", text: l.text}); }
    ev.sort((a, b) => (Date.parse(a.at || "") || 9e15) - (Date.parse(b.at || "") || 9e15));
    const n = ev.filter(e => !e.cls || e.cls === "bad").length;
    return `<div class="tl4-l t-${esc(key)}" data-tl4="${esc(key)}"><div class="tl4-h"><span class="ln-dot"></span>${esc(label)}<em>${dot ? esc(dot.state) : ""}${n ? " · " + n + " sent" : ""}</em></div>
      ${ev.length ? ev.map(e => `<button type="button" class="tl4-ev ${e.cls}" data-tl4-ev data-text="${esc(e.text)}"><b>${esc(e.title)}</b>${e.who ? " · " + esc(e.who) : ""}${e.at ? `<time datetime="${esc(e.at)}">${esc(day(e.at))} · ${esc(new Date(e.at).toLocaleTimeString("en-GB", {timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit"}))}</time>` : ""}${e.text ? `<small>${esc(e.text.slice(0, 90))}</small>` : ""}</button>`).join("") : `<div class="cg-off">Nothing sent yet.</div>`}
      <div class="tl4-next">Next: <b>${esc(nextOf(key, c, dot, r))}</b></div></div>`;
  }
  /** The top of the lead page: the 4 lanes side by side. */
  function timelines(r, card) {
    if (!r.dots?.length && !r.campaigns?.length) return lanesCard(r, card);
    const L = [["utopia_email", "Utopia Email"], ["salesblaster_email", "SalesBlaster Email"], ["linkedin", "LinkedIn"], ["network_map", "Network Map"]];
    return card("tl4", "send", "Direct Outreach", null, `${parts(r) ? `<div style="margin-bottom:10px">${parts(r)}</div>` : ""}<div class="tl4">${L.map(([k, l]) => timelineOf(k, l, r)).join("")}</div>`);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-tl4-ev]"); if (!b) return;
    const nx = b.nextElementSibling;
    if (nx && nx.classList.contains("tl4-txt")) { nx.remove(); return; }
    const t = b.dataset.text; if (!t) return;
    const d = document.createElement("div"); d.className = "tl4-txt"; d.textContent = t; b.after(d);
  });

  // ---- the inbox (the owner 12-20): GET /api/campaigns/inbox; a tap opens the lead
  let IB, IB_AT = 0;
  function inboxLoad() {
    if (Date.now() - IB_AT < 60_000 && IB !== undefined) return;
    IB_AT = Date.now();
    fetch(EE_URL("/api/campaigns/inbox", "_=" + Date.now()), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null).then(d => {
      IB = d; document.querySelectorAll("[data-ib]").forEach(el => { el.outerHTML = inbox(); });
    });
  }
  function inbox() {
    inboxLoad();
    const it = IB?.items || [];
    if (!it.length) return `<div class="ib" data-ib>${IB === undefined ? "" : `<div class="ib-h">Inbox<em>no campaign replies yet</em></div>`}</div>`;
    return `<div class="ib" data-ib><div class="ib-h">Inbox<em>${it.length} repl${it.length === 1 ? "y" : "ies"}, newest first</em></div><div class="ib-row">${it.map(x => `<button type="button" class="ib-it${x.positive ? " pos" : ""}" data-ib-open="${esc(x.lead_id || "")}" data-ib-acct="${esc(x.account_id || "")}">
      <span style="display:flex;align-items:center;gap:6px"><b>${esc(x.company || x.title || "Lead")}</b><span class="ib-tag">${esc(x.campaign)}</span>${x.at ? `<time datetime="${esc(x.at)}">${esc(agoText(x.at))}</time>` : ""}</span>
      <small>${esc(String(x.sender || "").replace(/<.*>/, "").trim())}${x.reply_class && x.reply_class !== "other" ? " · " + esc(x.reply_class) : ""}</small>
      <p>${esc(x.text || x.subject || "")}</p>
      ${x.draft ? `<span class="ib-dr" data-ib-draft="${esc(x.draft)}" role="button" tabindex="0" title="Tap for the full draft"><b>Draft ready</b> ${esc(x.draft.slice(0, 90))}${x.draft.length > 90 ? "…" : ""}</span>` : `<small${/^(Accepted on calendar|Accept the calendar invite)/.test(x.draft_why || "") ? ' class="ib-ok"' : ""}>${esc(x.draft_why || "Draft not ready yet")}</small>`}</button>`).join("")}</div></div>`;
  }
  // a tap on "Draft ready" opens the whole draft in place (the card itself still opens the lead)
  document.addEventListener("click", e => { const d = e.target.closest("[data-ib-draft]"); if (!d) return; e.preventDefault(); e.stopPropagation(); const full = d.dataset.ibDraft, open = d.classList.toggle("open"); d.innerHTML = open ? `<b>Draft ready</b> ${esc(full)}` : `<b>Draft ready</b> ${esc(full.slice(0, 90))}${full.length > 90 ? "…" : ""}`; }, true);
  document.addEventListener("click", e => { const b = e.target.closest("[data-ib-open]"); if (!b || !b.dataset.ibOpen) return; e.preventDefault(); if (b.dataset.ibAcct) { location.assign("/account/?a=" + encodeURIComponent(b.dataset.ibAcct)); return; } location.assign(location.pathname + "?lead=" + encodeURIComponent(b.dataset.ibOpen)); });
  return {inbox, row: rowKeep, page, overview, people, lanesCard, timelines, _rows, strip, stripLoad, dots, parts};
})();
window.EECampaigns = EECampaigns;
