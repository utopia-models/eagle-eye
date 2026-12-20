// ACCOUNTS view (the owner card 11-21 ~8:50 PM): a row = someone who replied or booked. Columns lead with the next step + when,
// then the owner (the owner or an agent), who it is, and the last thing they said; sorted by due soonest (the API sorts).
// Data: GET /api/accounts on the Eagle Eye v2 server (replies, bookings, next_steps). No rows -> the empty-state component.
const EEAccounts = (() => {
  const API = "/api/accounts";
  let SELF = "", LIVE = new Map(), LOADED = false;   // the tenant whose accounts these are (the API names it): a next step owned by that person, not an agent, gets the person style
  const css = `
/* EAGLE-EYE-1220 #9: the Accounts bar fit a 390 px phone (it was 418 px wide: the page scrolled sideways) */
@media (max-width:520px){body[data-view=accounts] #bar{height:auto;min-height:44px;flex-wrap:wrap;row-gap:6px;padding:6px 16px;overflow:hidden}body[data-view=accounts] #bar>span:last-child{display:none}}
body[data-view=accounts] #list{overflow-x:hidden}
.rrow{position:relative;display:grid;grid-template-columns:236px 104px minmax(0,1fr) minmax(0,1.25fr) 112px;align-items:center;column-gap:16px;min-height:72px;
  padding:10px 24px;border-bottom:1px solid var(--ds-gray-300);cursor:pointer;transition:background .14s ease,box-shadow .18s ease}
.rrow:hover{background:var(--ds-background-100);box-shadow:inset 2px 0 0 var(--uto-color-accent)}
.rhead{display:grid;grid-template-columns:236px 104px minmax(0,1fr) minmax(0,1.25fr) 112px;column-gap:16px;align-items:center;height:32px;padding:0 24px;
  border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.rhead span:last-child{text-align:right}
.nx{display:flex;min-width:0;flex-direction:column;align-items:flex-start;gap:5px}
.nx .what{display:inline-flex;max-width:100%;align-items:center;gap:6px;height:26px;padding:0 10px 0 8px;border-radius:7px;border:1px solid var(--ds-gray-500);
  background:var(--ds-gray-100);color:var(--ds-gray-900);font:600 13px/1 Geist,sans-serif;letter-spacing:-.005em}
.nx .what .i{flex:none;width:15px;height:15px;color:var(--ds-gray-900)}
.nx .what b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.nx .what.none{border-style:dashed;border-color:var(--ds-gray-800);background:transparent;color:var(--ds-gray-700)}
.due{display:inline-flex;align-items:center;gap:6px;font:500 12px/1 Geist,sans-serif;color:var(--ds-gray-900);font-variant-numeric:tabular-nums;white-space:nowrap}
.due::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--ds-gray-800)}
.due.soon{color:var(--uto-color-accent-text)}.due.soon::before{background:var(--uto-color-accent)}
.due.over{color:var(--ds-gray-900)}.due.over::before{background:var(--ds-gray-900);animation:ping 1.6s infinite}
.due.open{color:var(--ds-gray-700)}
.rrow.overdue{box-shadow:inset 3px 0 0 var(--ds-gray-900);background:var(--ds-background-100)}
.rrow.overdue .nx .what{border-color:var(--uto-color-accent);background:var(--ds-gray-200)}
.due.over{font-weight:700}
.own{display:inline-flex;max-width:100%;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:999px;border:1px solid var(--ds-gray-500);background:var(--ds-gray-100);
  font:500 12px/1 Geist,sans-serif;color:var(--ds-gray-1000);text-transform:capitalize;white-space:nowrap;justify-self:start}
.own .i{flex:none;width:13px;height:13px;color:var(--ds-gray-700)}
.own.self{border-color:var(--ds-gray-500);color:var(--ds-gray-900)}.own.self .i{color:var(--ds-gray-900)}
.who{display:flex;min-width:0;flex-direction:column;gap:6px}
.who .tgt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.who .chips{display:flex;min-width:0;gap:5px;flex-wrap:nowrap;overflow:hidden}
.said{display:flex;min-width:0;align-items:center;gap:8px;flex-wrap:wrap}
.said q{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 14px/1.4 Geist,sans-serif;color:var(--ds-gray-900);quotes:"\\201C" "\\201D";font-weight:500}
.said .ch{flex:none}
.rrow .age{min-width:0}
@media (max-width:1100px){.rrow,.rhead{grid-template-columns:200px 96px minmax(0,1fr) minmax(0,1fr) 80px;column-gap:12px;padding-left:16px;padding-right:16px}}
@media (max-width:760px){.rhead{display:none}.rrow{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"nx age" "who own" "said said";row-gap:8px;padding:12px 16px}
  .rrow .nx{grid-area:nx}.rrow .own{grid-area:own;justify-self:end}.rrow .who{grid-area:who}.rrow .said{grid-area:said}.rrow .age{grid-area:age}}
/* UTO-11414: bold last-reply date on accounts list (phone) */
@media (max-width:760px){.rrow .age{font-weight:700;color:var(--ds-gray-1000)}}`;
  if (!document.getElementById("ee-accounts-css")) { const s = document.createElement("style"); s.id = "ee-accounts-css"; s.textContent = css; document.head.appendChild(s); }

  // the relationship labels (the owner 11-30): an unknown kind is shown as network, never as a client
  const AGENT_TYPES = {client: "client", prospect: "prospect", warm_prospect: "prospect", friend: "close_friend", close_friend: "close_friend", owner: "owner",
    job_post: "job", founder: "job", cold_apps: "job", sprint: "job", investor: "network", application: "job", upwork: "upwork", partner: "network", network: "network"};
  // API row -> the feed's row shape (detail.js renders it); keeps the account fields for the list
  function map(r) {
    const type = AGENT_TYPES[r.type] || "network";
    return {
      id: "R-" + r.id, account: r, type, lane: "accounts", target: r.name, signal: r.last?.said || null, ts: r.last?.at || null,
      status: r.status, stage: r.status, subs: [r.origin && r.origin !== type ? r.origin : null].filter(Boolean),
      agent: r.next && r.next.owner !== SELF ? r.next.owner : null, front: null, vsl: r.video ? "recorded" : null, video: r.video || null, videos: r.videos || [], oneshot: null, fit: null,
      sends: [], repl: r.last?.at ? [{ts: r.last.at, what: r.last.said || (r.last.channel || "") + " message"}] : [],
      log: r.next ? [{ts: r.next.due, who: r.next.owner, what: r.next.what}] : [], contact: {name: r.name, ch: r.last?.channel ? [r.last.channel] : []},
    };
  }
  async function load() {
    const d = await fetch(EE_URL(API, Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error("HTTP " + x.status); return x.json(); });
    SELF = d.self || "";
    // the live enrichment is slow after a restart (70-150 s): never hold the list on it; rows paint from /api/accounts, the next refresh picks the enrichment up
    fetch("/account-data/_list", {cache: "no-store"}).then(x => x.ok ? x.json() : null).then(l => { if (l) LIVE = new Map(l.rows.map(x => [x.id, x])); }).catch(() => {});
    LOADED = true;
    return {rows: (d.rows || []).map(map), pipelines: d.pipelines || [], built: d.built};
  }

  const day = 86400e3;
  function dueLabel(ts) {
    const now = Date.now(), dt = Date.parse(ts) - now, ET = ms => EE.fmt(ms, {year: "numeric", month: "numeric", day: "numeric"});
    const sameDay = ET(now) === ET(ts);
    const t = EE.fmt(ts, {hour: "numeric", minute: new Date(ts).getMinutes() ? "2-digit" : undefined}) + " Cairo";   // EE.fmt is Cairo time (UTO-13567)
    if (sameDay) return "Today " + t;
    if (dt > 0 && dt < 6 * day) return EE.fmt(ts, {weekday: "short"}) + " " + t;
    return EE.fmt(ts, {month: "short", day: "numeric"}) + (Math.abs(dt) < 6 * day ? " " + t : "");
  }
  const dueClass = ts => { const dt = Date.parse(ts) - Date.now(); return dt < 0 ? "over" : dt < day ? "soon" : ""; };
  const STEP_ICON = w => /call|meet/i.test(w) ? "rec" : /reply|answer/i.test(w) ? "reply" : /proposal|send|write/i.test(w) ? "send" : "check";

  // fleet#9128: the person's finished VSL plays on its page (the owner 12-01: a row never expands); the row only says it exists
  const vidPill = r => !r.video ? "" : `<span class="vslrow" data-vslrow="recorded" style="flex-basis:100%"><span class="pill">VSL: ${EE.esc(r.video.title)}</span></span>`;
  // the keys that name an account row to the calls list (ui/upcoming_calls.py link())
  const callKeys = r => ["account:" + r.accountId, "item:" + r.itemId, r.person?.id && "person:" + r.person.id, r.name && "name:" + String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()].filter(Boolean);
  const callSlot = r => window.EECalls ? EECalls.slot(...callKeys(r)) : "";
  const id4 = x => String(x.account?.accountId ?? x.accountId ?? x.id).replace(/[^0-9a-f]/gi, "").toLowerCase().slice(-4);   // fleet#10562: the last 4 of the account id, same rule as the app
  function row(x) {
    const {esc, icon, TYPE_ALL, ICON} = EE, r = x.account, n = r.next;
    const next = n ? `<span class="what" title="${esc(EE.nextWord(n.what))}">${icon(STEP_ICON(n.what))}<b>${esc(EE.nextWord(n.what))}</b></span>
        ${n.due ? `<span class="due ${dueClass(n.due)}" data-due="${esc(n.due)}" title="${esc(EE.exact(n.due))}">${esc(dueLabel(n.due))}</span>` : `<span class="due open">—</span>`}`
      : `<span class="what none">${icon("check")}<b>—</b></span>`;
    const owner = `<span></span>`;   // step 2b: the owner is a fleet agent name, internal
    const said = r.last ? (r.last.said ? `<q title="${esc(r.last.said)}">${esc(r.last.said)}</q>` : "") + (r.last.channel ? `<span class="sub ch">${icon(r.last.channel === "upwork" ? "upwork" : r.last.channel === "email" ? "mail" : "reply")}${esc(r.last.channel)}</span>` : "") : "";
    const since = r.last?.at ? (() => { const m = Math.max(0, Math.round((Date.now() - Date.parse(r.last.at)) / 60000)); return m <= 120 ? m + " min" : m < 2880 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d"; })() : "";
    return `<div data-row="${esc(x.id)}" class="rrow${n && n.due && Date.parse(n.due) < Date.now() ? " overdue" : ""}">
      <div class="nx">${next}</div>
      ${owner}
      <div class="who"><span class="tgt">${esc(r.name)}</span><span class="jid" data-jid title="Last 4 of the account id">#${id4(x)}</span>${callSlot(r)}<div class="chips"><span class="tb ${esc(x.type)}">${icon(ICON[x.type] || "client")}${esc(TYPE_ALL[x.type] || x.type)}</span>${r.status && r.status !== r.relationship && !(r.person && r.person.classification === r.status) ? `<span class="sub">${esc(r.status)}</span>` : ""}${(r.deals || []).map(d => `<span class="sub" data-deal="${esc(d.pipeline)}" title="${esc(d.title)}">${esc(d.pipeline[0].toUpperCase() + d.pipeline.slice(1))} · ${esc(d.stage.replace("_", " "))}</span>`).join("")}${r.origin && r.origin !== x.type && r.origin !== r.status ? `<span class="sub">${esc(r.origin)}</span>` : ""}</div>${vidPill(r)}</div>
      <div class="said">${said}</div>
      <span class="age">${since ? `<b>${esc(since)}</b><span>${esc(EE.day(r.last.at))}</span>` : ""}</span>
    </div>`;
  }
  // CRM model (the owner 12-01 cards): a person shows ONCE. Accounts = client, owner, close friend; a prospect (open deal) is a Leads row.
  // the owner 12-18 brand tag: the Twenty person's brand (owner | utopia | both; server accounts.ts `brand`). A both account shows under either brand, as a
  // HubSpot contact in two brands shows in each brand's list (https://knowledge.hubspot.com/branding/manage-your-brands-with-hubspot-brands).
  const inBrand = (x, b) => !b || x.account?.brand === b || x.account?.brand === "both";
  const inAccounts = x => EE.RV.ok(x) && (!EE.F.hasVideo || !!x.account?.has?.video) && (!EE.F.hasDemo || !!x.account?.has?.demo) && inBrand(x, EE.F.brand);   // UTO-17236: Videos recorded / Demos built (a video / a demo SENT to this person)
  const PIPE_CSS = `.pur{border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-200)}
.pur .ph{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 24px 6px;font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.pur .pp{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:999px;border:1px solid var(--ds-gray-500);background:var(--ds-gray-100);font:500 12px/1 Geist,sans-serif;letter-spacing:0;text-transform:none;color:var(--ds-gray-1000)}
.pur .pp b{font-weight:600;color:var(--uto-color-accent-text)}.pur .pp.zero{border-style:dashed;color:var(--ds-gray-700)}.pur .pp.zero b{color:var(--ds-gray-700)}
.pur .rrow{min-height:60px}`;
  if (!document.getElementById("ee-pursuit-css")) { const s = document.createElement("style"); s.id = "ee-pursuit-css"; s.textContent = PIPE_CSS; document.head.appendChild(s); }
  // the Deals kind in Leads: people with an open deal, each with its deal stage, and the four pipelines with their open counts
  function pursuit(rows, pipelines) {
    if (EE.Q && EE.Q.q) return "";   // a search shows the leads that match and nothing above them (fleet#2097)
    const esc = EE.esc, mine = EE.prospectRows(rows);
    if (!mine.length && !(pipelines || []).length) return "";
    const pills = (pipelines || []).map(p => `<span class="pp${p.open ? "" : " zero"}" title="${esc(p.label)} pipeline: ${p.open} open of ${p.total}">${esc(p.label)} <b>${p.open}</b></span>`).join("");
    return `<div class="pur"><div class="ph">Pipelines ${pills}</div>${mine.length ? mine.map(row).join("") : ""}</div>`;
  }
  // ACCOUNTS CRM (the owner 12-03: "see more data like copilot vs autopilot along with any other CRM data so that I can actually understand the
  // architecture of our accounts system"). Copied, not invented (research: ~chief-of-staff/eagle-accounts/research.md): the row is Affinity's and
  // Attio's auto-filled relationship columns (last in, last out, next step, read from the ledger, never typed); the mode is Front's Copilot /
  // Autopilot naming with Intercom Fin's AI-vs-human state on each conversation; the strip is Fin's one-row "how it works" picture with live
  // counts. Words are ADR 0042's. Gold is the only accent: Autopilot is the filled bronze chip, Copilot outlined, Hold dashed (red = broken only).
  const CRM_CSS = `
.rcrow,.rchead{display:grid;grid-template-columns:minmax(150px,1fr) minmax(220px,2.2fr) 90px minmax(130px,1fr);column-gap:14px;align-items:center;padding:0 24px}
.rchead{height:32px;border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-100);font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.rcrow{min-height:68px;padding-top:10px;padding-bottom:10px;border-bottom:1px solid var(--ds-gray-300);cursor:pointer;transition:background .14s ease,box-shadow .18s ease}
.rcrow:hover{background:var(--ds-background-100);box-shadow:inset 2px 0 0 var(--uto-color-accent)}
.rcrow .c{display:flex;min-width:0;flex-direction:column;gap:5px;font:500 12.5px/1.3 Geist,sans-serif;color:var(--ds-gray-1000)}
.rcrow .c .m{font:400 12px/1.3 Geist,sans-serif;color:var(--ds-gray-700);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rcrow .c .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rcrow .nm{font:600 14px/1.2 Geist,sans-serif;color:var(--ds-gray-1000)}
.rcrow .lab{display:block;font:400 12px/1.2 Geist,sans-serif;color:var(--ds-gray-700);text-transform:capitalize}
.rcrow .k{display:none}
.rcrow .rq{display:block;margin-top:4px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 12.5px/1.3 Geist,sans-serif;font-style:italic;color:var(--ds-gray-900);quotes:"\\201C" "\\201D"}
.rmode{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;font:600 12px/1 Geist,sans-serif;white-space:nowrap;border:1px solid;width:max-content}
.rmode .i{width:13px;height:13px}
.rmode.autopilot{color:var(--ds-gray-900);background:var(--ds-gray-200);border-color:var(--ds-gray-500)}
.rmode.copilot{color:var(--ds-gray-1000);background:transparent;border-color:var(--ds-gray-800)}
.rmode.none{color:var(--ds-gray-600);border-style:dashed;border-color:var(--ds-gray-500)}
.rhold{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;font:600 11px/1 Geist,sans-serif;color:var(--uto-color-accent-text);border:1px dashed var(--ds-gray-500);width:max-content}
.rhold.off{color:var(--ds-gray-600);border:0;padding:0;font-weight:500}
.rcards{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:22px;padding:0 7px;border-radius:999px;font:700 12px/1 Geist,sans-serif;color:var(--ds-gray-900);background:var(--ds-gray-200);border:1px solid var(--ds-gray-500);width:max-content}
.rthr{font:500 11px/1.2 Geist,sans-serif;color:var(--ds-gray-700);white-space:nowrap}.rthr.open{color:var(--ds-gray-900);font-weight:700}
.rcards.zero{color:var(--ds-gray-600);background:transparent;border-color:var(--ds-gray-400);font-weight:500}
.rowed{display:block;margin-top:3px;font:600 11.5px/1.2 Inter,sans-serif;color:var(--ds-gray-900)}
.rago{font-variant-numeric:tabular-nums}.rago b{font-weight:600;color:var(--ds-gray-1000)}.rago.none{color:var(--ds-gray-600)}
.rcrow .docs{flex-direction:row;flex-wrap:wrap;gap:6px}
.rcrow .docs a{font:500 12px/1 Geist,sans-serif;color:var(--uto-color-accent-text);text-decoration:none;border-bottom:1px solid var(--ds-gray-500);padding-bottom:2px}
.rcrow .docs a:hover{color:var(--ds-gray-900);border-color:var(--ds-gray-900)}
.rcrow .docs .no{font:400 12px/1 Geist,sans-serif;color:var(--ds-gray-800)}
@media (max-width:1100px){.rcrow,.rchead{grid-template-columns:minmax(140px,1fr) minmax(200px,2fr) 80px minmax(120px,1fr);padding:0 16px}.rcrow .val,.rchead .val{display:none}}
@media (max-width:760px){.rchead{display:none}
  .rcrow{grid-template-columns:1fr auto;row-gap:8px;padding:12px 16px}.rcrow .chc{grid-column:1/-1;order:3}.rcrow .nxc{order:4}
  .rcrow .k{display:block;font:600 10.5px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-600)}}`;
  if (!document.getElementById("ee-crm-css")) { const s = document.createElement("style"); s.id = "ee-crm-css"; s.textContent = CRM_CSS; document.head.appendChild(s); }

  const GQ_CSS = `.gq{border-bottom:1px solid var(--ds-gray-300);background:var(--ds-background-200)}
.gq .gh{padding:12px 24px 6px;font:600 11px/1 Geist,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700)}
.gq .gr{display:grid;grid-template-columns:14px minmax(120px,1fr) minmax(220px,3fr) auto;column-gap:14px;align-items:center;padding:10px 24px;border-top:1px solid var(--ds-gray-300)}
.gq .gd{width:10px;height:10px;border-radius:999px;background:var(--ds-green-700)}.gq .gd.yellow{background:var(--uto-color-accent)}.gq .gd.red{background:var(--ds-red-700)}
.gq .gn{font:600 14px/1.2 Geist,sans-serif;color:var(--ds-gray-1000)}.gq .gn small{display:block;font:400 12px/1.3 Geist,sans-serif;color:var(--ds-gray-700)}
.gq .gt{font:400 12.5px/1.35 Geist,sans-serif;font-style:italic;color:var(--ds-gray-900)}
.gq button{height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--ds-gray-800);background:transparent;color:var(--ds-gray-1000);font:600 12px/1 Geist,sans-serif;cursor:pointer}
.gq button:disabled{color:var(--ds-gray-600);border-style:dashed;cursor:default}
@media (max-width:760px){.gq .gr{grid-template-columns:14px 1fr;row-gap:6px;padding:10px 16px}.gq .gt,.gq button{grid-column:2}.gq .gh{padding:12px 16px 6px}}`;
  if (!document.getElementById("ee-gq-css")) { const s = document.createElement("style"); s.id = "ee-gq-css"; s.textContent = GQ_CSS; document.head.appendChild(s); }
  // UTO-22268 (Gainsight scorecard health): the daily gone-quiet list, worst first, a red/yellow/green dot per account and its drafted reply; the button posts ONE copilot card
  let GQ = [];
  const gqLoad = () => fetch("/api/gone-quiet").then(r => r.json()).then(j => { GQ = j.rows || []; if (window.APP && document.body.dataset.view === "accounts") APP.paint(false, true); }).catch(() => {});
  setTimeout(gqLoad, 0); setInterval(gqLoad, 300000);
  function gone() {
    if (!GQ.length) return "";
    const esc = EE.esc, row = g => `<div class="gr" data-gq="${esc(g.id)}"><span class="gd ${esc(g.band)}" title="${esc(g.band)}"></span>
      <span class="gn">${esc(g.name)}<small>${g.silentDays == null ? "never contacted" : esc(g.silentDays) + " d quiet"} of ${esc(g.intervalDays)} d</small></span>
      <span class="gt">${esc(g.draft)}</span><button type="button" data-gqcard="${esc(g.id)}">Make card</button></div>`;
    return `<div class="gq"><div class="gh">Gone quiet · ${GQ.length}</div>${GQ.map(row).join("")}</div>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-gqcard]"); if (!b) return; e.stopPropagation(); b.disabled = true; b.textContent = "Posting";
    fetch("/api/gone-quiet/card", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id: b.dataset.gqcard})})
      .then(r => r.json()).then(j => { b.textContent = j.ok ? "Card posted" : "Held: " + String(j.deny || j.why || j.error || "").slice(0, 24); }).catch(() => { b.textContent = "Failed"; b.disabled = false; });
  }, true);
  const ago = ts => { if (!ts) return null; const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000)); return m < 60 ? m + " min" : m < 2880 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d"; };
  const CH = {sms: "SMS", whatsapp: "WhatsApp", upwork: "Upwork", email: "Email", linkedin: "LinkedIn", rcs: "RCS"};
  // HubSpot company index (https://knowledge.hubspot.com): one row per account with its live data; the row opens the record page (/account/)
  // product labels only: personal groupings (owner, close friend, ...) read Contact; Utopia's own labels belong to its workspace saved view
  const REL = {client: "Client", warm_prospect: "Prospect", prospect: "Prospect"};
  const snip = t => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > 110 ? t.slice(0, 107) + "..." : t; };
  const when = ts => ts ? EE.fmt(ts, {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false}) + " Cairo" : "";
  function crmRow(x) {
    // fleet-3hkqr: an account with no live thread yet (a campaign lead converted on its email reply: chess.com, Strivacity) shows the API's last message (replies store); no In/Out, the API row does not say which way it went
    const {esc} = EE, r = x.account, v = LIVE.get(r.accountId || x.id.replace(/^R-/, "")) || {}, l = v.last || (r.last?.at ? {dir: "", channel: CH[r.last.channel] || r.last.channel, at: r.last.at, text: r.last.said} : null), n = r.next;
    const said = l ? `<span class="m">${l.dir === "out" ? "Out" : l.dir === "in" ? "In" : ""}${l.channel ? (l.dir ? " · " : "") + esc(String(l.channel).replace(/^\d{3}\s+/, "")) : ""} · ${esc(when(l.at))}</span><span class="t">${esc(snip(l.text)) || "&nbsp;"}</span>` : `<span class="m">No messages yet</span>`;
    const owed = v.owedSince ? `<span class="rowed" data-owed title="Their message is newer than our last reply">Owed reply since ${esc(when(v.owedSince))}</span>` : "";
    return `<div data-row="${esc(x.id)}" class="rcrow">
      <div class="c who"><div><span class="nm">${esc(r.name)}</span><span class="lab">${esc(REL[r.type] || "Contact")}</span></div></div>
      <div class="c chc"><span class="k">Last message</span>${said}${owed}</div>
      <div class="c cardc"><span class="k">Open threads</span><span class="rcards${v.openThreads ? "" : " zero"}">${v.openThreads || 0}</span>${(v.threads || []).map(t => `<span class="rthr${t.open ? " open" : ""}" data-thread="${esc(t.tab)}" title="${esc(t.label)}${t.lastIn ? ", they last wrote " + esc(when(t.lastIn)) : ""}${t.open ? ", waiting on us" : ""}">${esc(t.label)}</span>`).join("")}</div>
      <div class="c nxc"><span class="k">Next step</span><span class="t">${n ? esc(EE.nextWord(n.what)) + (n.due ? ` <span class="m">${esc(dueLabel(n.due))}</span>` : "") : "—"}</span></div>
    </div>`;
  }
  function list(rows, all = rows) {
    if (EE.RV.chip === "deals") { const p = EE.prospectRows(EE.data?.accounts || rows); return `<div data-pursuit>${pursuit(EE.data?.accounts || rows, EE.data?.pipelines) || ""}</div>` + (p.length ? "" : `<div class="empty">${EE.icon("inbox")}No open deals</div>`); }   // Deals moved here from Leads (the owner 12-07)
    rows = rows.filter(inAccounts);
    const calls = window.EECalls ? EECalls.strip("accounts") : "";
    if (!rows.length) return calls + (EE.RV.chip === "owed" ? `<div class="empty">${EE.icon("check")}Nobody is waiting on a reply</div>` : `<div class="empty">${EE.icon("client")}${LOADED ? "No accounts" : "Loading accounts"}</div>`);   // a slow first read (Ra under load) is Loading, never "No accounts"
    return calls + gone() + `<div class="rchead"><span>Account</span><span>Last message</span><span>Open threads</span><span>Next step</span></div>` + rows.slice().sort((a, b) => Date.parse(LIVE.get(b.account.accountId)?.last?.at || b.account.last?.at || 0) - Date.parse(LIVE.get(a.account.accountId)?.last?.at || a.account.last?.at || 0)).map(crmRow).join("");
  }
  function bar(rows) {
    const all = rows.filter(x => EE.RV.ok(x));   // the brand counts ignore the brand chip itself
    rows = rows.filter(inAccounts);
    const {icon} = EE, due = rows.filter(r => r.account.next?.due && Date.parse(r.account.next.due) - Date.now() < day).length;
    const hc = (k, l) => `<button type="button" data-f="${k}" data-v="1" aria-pressed="${!!EE.F[k]}" class="svchip">${l}</button>`;
    const bc = (b, l) => `<button type="button" data-f="brand" data-v="${b}" data-brand="${b}" aria-pressed="${EE.F.brand === b}" class="svchip">${l} <b>${all.filter(x => inBrand(x, b)).length}</b></button>`;
    return `${bc("owner", "the owner")}${bc("utopia", "Utopia")}<span class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[13px] text-mute">${icon("client", "!w-3.5 !h-3.5")}<b class="text-ink font-semibold">${rows.length}</b></span>
      <span class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[13px] text-mute">${icon("rec", "!w-3.5 !h-3.5")}<b class="text-pale font-semibold">${due}</b>24 h</span>
      <span class="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-dim">${icon("down", "!w-3.5 !h-3.5")}Due</span>`;
  }
  setInterval(() => document.querySelectorAll(".due[data-due]").forEach(el => { el.className = "due " + dueClass(el.dataset.due); }), 30000);
  return {load, list, gone, row, crmRow, bar, map, pursuit};
})();
window.EEAccounts = EEAccounts;
