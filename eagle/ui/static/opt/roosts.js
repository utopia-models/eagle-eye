// ROOSTS view (Tyler card 11-21 ~8:50 PM): a row = someone who replied or booked. Columns lead with the next step + when,
// then the owner (Tyler or an agent), who it is, and the last thing they said; sorted by due soonest (the API sorts).
// Data: GET /api/roosts on the Eagle Eye v2 server (replies, bookings, next_steps). No rows -> the empty-state component.
const EERoosts = (() => {
  const API = "/api/roosts";
  let SELF = "", SYSTEM = null;   // SYSTEM: the roost system's live counts (Tyler 12-03), for the strip above the list   // the tenant whose roosts these are (the API names it): a next step owned by that person, not an agent, gets the person style
  const css = `
.rrow{position:relative;display:grid;grid-template-columns:236px 104px minmax(0,1fr) minmax(0,1.25fr) 112px;align-items:center;column-gap:16px;min-height:72px;
  padding:10px 24px;border-bottom:1px solid var(--uto-color-surface-hover);cursor:pointer;transition:background .14s ease,box-shadow .18s ease}
.rrow:hover{background:var(--uto-color-bg);box-shadow:inset 2px 0 0 var(--uto-color-accent)}
.rhead{display:grid;grid-template-columns:236px 104px minmax(0,1fr) minmax(0,1.25fr) 112px;column-gap:16px;align-items:center;height:32px;padding:0 24px;
  border-bottom:1px solid var(--uto-color-surface-hover);background:var(--uto-color-bg);font:600 11px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.rhead span:last-child{text-align:right}
.nx{display:flex;min-width:0;flex-direction:column;align-items:flex-start;gap:5px}
.nx .what{display:inline-flex;max-width:100%;align-items:center;gap:6px;height:26px;padding:0 10px 0 8px;border-radius:7px;border:1px solid var(--uto-color-geist-gray-500);
  background:var(--uto-color-surface);color:var(--uto-color-accent);font:600 13px/1 Inter,sans-serif;letter-spacing:-.005em}
.nx .what .i{flex:none;width:15px;height:15px;color:var(--uto-color-accent)}
.nx .what b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.nx .what.none{border-style:dashed;border-color:var(--uto-color-geist-gray-500);background:transparent;color:var(--uto-color-ink-3)}
.due{display:inline-flex;align-items:center;gap:6px;font:500 12px/1 Inter,sans-serif;color:var(--uto-color-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.due::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--uto-color-geist-gray-500)}
.due.soon{color:var(--uto-color-accent)}.due.soon::before{background:var(--uto-color-accent)}
.due.over{color:var(--uto-color-accent)}.due.over::before{background:var(--uto-color-accent);animation:ping 1.6s infinite}
.due.open{color:var(--uto-color-ink-3)}
.rrow.overdue{box-shadow:inset 3px 0 0 var(--uto-color-accent);background:var(--uto-color-bg)}
.rrow.overdue .nx .what{border-color:var(--uto-color-accent);background:var(--uto-color-surface)}
.due.over{font-weight:700}
.own{display:inline-flex;max-width:100%;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:999px;border:1px solid var(--uto-color-geist-gray-400);background:var(--uto-color-bg);
  font:500 12px/1 Inter,sans-serif;color:var(--uto-color-ink);text-transform:capitalize;white-space:nowrap;justify-self:start}
.own .i{flex:none;width:13px;height:13px;color:var(--uto-color-ink-3)}
.own.self{border-color:var(--uto-color-geist-gray-500);color:var(--uto-color-accent)}.own.self .i{color:var(--uto-color-accent)}
.who{display:flex;min-width:0;flex-direction:column;gap:6px}
.who .tgt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.who .chips{display:flex;min-width:0;gap:5px;flex-wrap:nowrap;overflow:hidden}
.said{display:flex;min-width:0;align-items:center;gap:8px;flex-wrap:wrap}
.said q{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 14px/1.4 Inter,sans-serif;color:var(--uto-color-accent);quotes:"\\201C" "\\201D";font-weight:500}
.said .ch{flex:none}
.rrow .age{min-width:0}
@media (max-width:1100px){.rrow,.rhead{grid-template-columns:200px 96px minmax(0,1fr) minmax(0,1fr) 80px;column-gap:12px;padding-left:16px;padding-right:16px}}
@media (max-width:760px){.rhead{display:none}.rrow{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"nx age" "who own" "said said";row-gap:8px;padding:12px 16px}
  .rrow .nx{grid-area:nx}.rrow .own{grid-area:own;justify-self:end}.rrow .who{grid-area:who}.rrow .said{grid-area:said}.rrow .age{grid-area:age}}
/* UTO-11414: bold last-reply date on roosts list (phone) */
@media (max-width:760px){.rrow .age{font-weight:700;color:var(--uto-color-ink)}}`;
  if (!document.getElementById("ee-roosts-css")) { const s = document.createElement("style"); s.id = "ee-roosts-css"; s.textContent = css; document.head.appendChild(s); }

  // the relationship labels (Tyler 11-30): an unknown kind is shown as network, never as a client
  const AGENT_TYPES = {client: "client", prospect: "prospect", warm_prospect: "prospect", friend: "close_friend", close_friend: "close_friend", owner: "owner",
    job_post: "job", founder: "job", cold_apps: "job", sprint: "job", investor: "network", application: "job", upwork: "upwork", partner: "network", network: "network"};
  // API row -> the feed's row shape (detail.js renders it); keeps the roost fields for the list
  function map(r) {
    const type = AGENT_TYPES[r.type] || "network";
    return {
      id: "R-" + r.id, roost: r, type, lane: "roosts", target: r.name, signal: r.last?.said || null, ts: r.last?.at || null,
      status: r.status, stage: r.status, subs: [r.origin && r.origin !== type ? r.origin : null].filter(Boolean),
      agent: r.next && r.next.owner !== SELF ? r.next.owner : null, front: null, vsl: r.video ? "recorded" : null, video: r.video || null, oneshot: null, fit: null,
      sends: [], repl: r.last?.at ? [{ts: r.last.at, what: r.last.said || (r.last.channel || "") + " message"}] : [],
      log: r.next ? [{ts: r.next.due, who: r.next.owner, what: r.next.what}] : [], contact: {name: r.name, ch: r.last?.channel ? [r.last.channel] : []},
    };
  }
  async function load() {
    const d = await fetch(EE_URL(API, Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error("HTTP " + x.status); return x.json(); });
    SELF = d.self || ""; SYSTEM = d.system || null;
    return {rows: (d.rows || []).map(map), pipelines: d.pipelines || [], built: d.built};
  }

  const day = 86400e3;
  function dueLabel(ts) {
    const now = Date.now(), dt = Date.parse(ts) - now, ET = ms => EE.fmt(ms, {year: "numeric", month: "numeric", day: "numeric"});
    const sameDay = ET(now) === ET(ts);
    const t = EE.fmt(ts, {hour: "numeric", minute: new Date(ts).getMinutes() ? "2-digit" : undefined}) + " ET";
    if (sameDay) return "Today " + t;
    if (dt > 0 && dt < 6 * day) return EE.fmt(ts, {weekday: "short"}) + " " + t;
    return EE.fmt(ts, {month: "short", day: "numeric"}) + (Math.abs(dt) < 6 * day ? " " + t : "");
  }
  const dueClass = ts => { const dt = Date.parse(ts) - Date.now(); return dt < 0 ? "over" : dt < day ? "soon" : ""; };
  const STEP_ICON = w => /call|meet/i.test(w) ? "rec" : /reply|answer/i.test(w) ? "reply" : /proposal|send|write/i.test(w) ? "send" : "check";

  // CRM person (the LinkedIn export): classification and the close-friend flag, as the same .sub chips the row already uses
  const CLS = {recruiter: "Recruiter", hiring_manager: "Hiring manager", classmate: "Classmate", other: "Other"};
  const crmChips = r => !r.person ? "" : `<span class="sub" data-crm="class">${esc(CLS[r.person.classification] || r.person.classification)}</span>`
    + (r.person.closeFriend ? `<span class="sub" data-crm="close">Close friend</span>` : r.person.likelyClose ? `<span class="sub" data-crm="likely">Likely close</span>` : "");
  // fleet#9128: the person's finished VSL plays on its page (Tyler 12-01: a row never expands); the row only says it exists
  const vidPill = r => !r.video ? "" : `<span class="vslrow" data-vslrow="recorded" style="flex-basis:100%"><span class="pill">VSL: ${EE.esc(r.video.title)}</span></span>`;
  // ADR 0037 (UTO-5950): the roost's mode, from its contacts profile: Copilot = Tyler sends every text from a card, Autopilot = the fleet sends
  const MODE = {copilot: ["Copilot", "Copilot: every text is a card to Tyler; nothing sends unprompted"],
    autopilot: ["Autopilot", "Autopilot: the fleet sends within this roost's classes and reports back"]};
  const modeChip = r => !MODE[r.mode] ? "" : `<span class="sub" data-mode="${EE.esc(r.mode)}" title="${EE.esc(MODE[r.mode][1])}">${EE.esc(MODE[r.mode][0])}</span>`;
  // the keys that name a roost row to the calls list (ui/upcoming_calls.py link())
  const callKeys = r => ["roost:" + r.roostId, "item:" + r.itemId, r.person?.id && "person:" + r.person.id, r.name && "name:" + String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()].filter(Boolean);
  const callSlot = r => window.EECalls ? EECalls.slot(...callKeys(r)) : "";
  function row(x) {
    const {esc, icon, TYPE_ALL, ICON} = EE, r = x.roost, n = r.next;
    const next = n ? `<span class="what" title="${esc(n.what)}">${icon(STEP_ICON(n.what))}<b>${esc(n.what)}</b></span>
        ${n.due ? `<span class="due ${dueClass(n.due)}" data-due="${esc(n.due)}" title="${esc(EE.exact(n.due))}">${esc(dueLabel(n.due))}</span>` : `<span class="due open">—</span>`}`
      : `<span class="what none">${icon("check")}<b>—</b></span>`;
    const owner = n ? `<span class="own ${n.owner === SELF ? "self" : ""}" title="Owner">${icon(n.owner === SELF ? "user" : "bot")}${esc(n.owner)}</span>` : `<span></span>`;
    const said = r.last ? (r.last.said ? `<q title="${esc(r.last.said)}">${esc(r.last.said)}</q>` : "") + (r.last.channel ? `<span class="sub ch">${icon(r.last.channel === "upwork" ? "upwork" : r.last.channel === "email" ? "mail" : "reply")}${esc(r.last.channel)}</span>` : "") : "";
    const since = r.last?.at ? (() => { const m = Math.max(0, Math.round((Date.now() - Date.parse(r.last.at)) / 60000)); return m <= 120 ? m + " min" : m < 2880 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d"; })() : "";
    return `<div data-row="${esc(x.id)}" class="rrow${n && n.due && Date.parse(n.due) < Date.now() ? " overdue" : ""}">
      <div class="nx">${next}</div>
      ${owner}
      <div class="who"><span class="tgt">${esc(r.name)}</span>${callSlot(r)}<div class="chips"><span class="tb ${esc(x.type)}">${icon(ICON[x.type] || "client")}${esc(TYPE_ALL[x.type] || x.type)}</span>${modeChip(r)}${r.status && r.status !== r.relationship && !(r.person && r.person.classification === r.status) ? `<span class="sub">${esc(r.status)}</span>` : ""}${crmChips(r)}${(r.deals || []).map(d => `<span class="sub" data-deal="${esc(d.pipeline)}" title="${esc(d.title)}">${esc(d.pipeline[0].toUpperCase() + d.pipeline.slice(1))} · ${esc(d.stage.replace("_", " "))}</span>`).join("")}${r.origin && r.origin !== x.type && r.origin !== r.status ? `<span class="sub">${esc(r.origin)}</span>` : ""}</div>${vidPill(r)}</div>
      <div class="said">${said}</div>
      <span class="age">${since ? `<b>${esc(since)}</b><span>${esc(EE.day(r.last.at))}</span>` : ""}</span>
    </div>`;
  }
  // CRM model (Tyler 12-01 cards): a person shows ONCE. Roosts = client, owner, close friend; a prospect (open deal) is a Hunts row.
  const inRoosts = x => EE.RV.ok(x);
  const PIPE_CSS = `.pur{border-bottom:1px solid var(--uto-color-surface-hover);background:var(--uto-color-bg-deep)}
.pur .ph{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 24px 6px;font:600 11px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.pur .pp{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border-radius:999px;border:1px solid var(--uto-color-geist-gray-400);background:var(--uto-color-bg);font:500 12px/1 Inter,sans-serif;letter-spacing:0;text-transform:none;color:var(--uto-color-ink)}
.pur .pp b{font-weight:600;color:var(--uto-color-accent)}.pur .pp.zero{border-style:dashed;color:var(--uto-color-ink-3)}.pur .pp.zero b{color:var(--uto-color-ink-3)}
.pur .rrow{min-height:60px}`;
  if (!document.getElementById("ee-pursuit-css")) { const s = document.createElement("style"); s.id = "ee-pursuit-css"; s.textContent = PIPE_CSS; document.head.appendChild(s); }
  // the Deals kind in Hunts: people with an open deal, each with its deal stage, and the four pipelines with their open counts
  function pursuit(rows, pipelines) {
    if (EE.Q && EE.Q.q) return "";   // a search shows the hunts that match and nothing above them (fleet#2097)
    const esc = EE.esc, mine = EE.prospectRows(rows);
    if (!mine.length && !(pipelines || []).length) return "";
    const pills = (pipelines || []).map(p => `<span class="pp${p.open ? "" : " zero"}" title="${esc(p.label)} pipeline: ${p.open} open of ${p.total}">${esc(p.label)} <b>${p.open}</b></span>`).join("");
    return `<div class="pur"><div class="ph">Pipelines ${pills}</div>${mine.length ? mine.map(row).join("") : ""}</div>`;
  }
  // ROOSTS CRM (Tyler 12-03: "see more data like copilot vs autopilot along with any other CRM data so that I can actually understand the
  // architecture of our roosts system"). Copied, not invented (research: ~chief-of-staff/eagle-roosts/research.md): the row is Affinity's and
  // Attio's auto-filled relationship columns (last in, last out, next step, read from the ledger, never typed); the mode is Front's Copilot /
  // Autopilot naming with Intercom Fin's AI-vs-human state on each conversation; the strip is Fin's one-row "how it works" picture with live
  // counts. Words are ADR 0042's. Gold is the only accent: Autopilot is the filled bronze chip, Copilot outlined, Hold dashed (red = broken only).
  const CRM_CSS = `
.rsys{border-bottom:1px solid var(--uto-color-surface-hover);background:var(--uto-color-bg-deep);padding:14px 24px 12px}
.rsys .cap{display:flex;align-items:baseline;gap:10px;margin-bottom:10px;font:600 11px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.rsys .cap span{font-weight:500;letter-spacing:0;text-transform:none;color:var(--uto-color-geist-gray-800)}
.rsys ol{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;margin:0;padding:0;list-style:none}
.rsys li{position:relative;min-width:0;padding:10px 14px 10px 12px;border:1px solid var(--uto-color-geist-gray-300);background:var(--uto-color-bg);margin-right:22px;border-radius:8px}
.rsys li:not(:last-child)::after{content:"";position:absolute;right:-17px;top:50%;width:12px;height:1px;background:var(--uto-color-geist-gray-500)}
.rsys li:not(:last-child)::before{content:"";position:absolute;right:-18px;top:calc(50% - 3px);border:3px solid transparent;border-left:4px solid var(--uto-color-geist-gray-500);border-right:0}
.rsys li:last-child{margin-right:0}
.rsys .k{display:flex;align-items:center;gap:6px;font:600 12.5px/1.2 Inter,sans-serif;color:var(--uto-color-ink)}
.rsys .k i{font-style:normal;font:600 10px/1 Inter,sans-serif;color:var(--uto-color-accent);border:1px solid var(--uto-color-geist-gray-500);border-radius:4px;padding:2px 4px}
.rsys .v{margin-top:6px;font:500 12px/1.35 Inter,sans-serif;color:var(--uto-color-ink-2);font-variant-numeric:tabular-nums}
.rsys .v b{color:var(--uto-color-accent);font-weight:600}
.rsys .w{margin-top:4px;font:400 11.5px/1.35 Inter,sans-serif;color:var(--uto-color-geist-gray-800)}
.rcrow,.rchead{display:grid;grid-template-columns:minmax(150px,1.1fr) 116px 112px 92px 60px minmax(140px,1.3fr) 96px minmax(120px,1fr) 104px;column-gap:14px;align-items:center;padding:0 24px}
.rchead{height:32px;border-bottom:1px solid var(--uto-color-surface-hover);background:var(--uto-color-bg);font:600 11px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-ink-3)}
.rcrow{min-height:68px;padding-top:10px;padding-bottom:10px;border-bottom:1px solid var(--uto-color-surface-hover);cursor:pointer;transition:background .14s ease,box-shadow .18s ease}
.rcrow:hover{background:var(--uto-color-bg);box-shadow:inset 2px 0 0 var(--uto-color-accent)}
.rcrow .c{display:flex;min-width:0;flex-direction:column;gap:5px;font:500 12.5px/1.3 Inter,sans-serif;color:var(--uto-color-ink)}
.rcrow .c .m{font:400 12px/1.3 Inter,sans-serif;color:var(--uto-color-ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rcrow .c .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rcrow .nm{font:600 14px/1.2 Inter,sans-serif;color:var(--uto-color-ink)}
.rcrow .lab{display:block;font:400 12px/1.2 Inter,sans-serif;color:var(--uto-color-ink-3);text-transform:capitalize}
.rcrow .k{display:none}
.rcrow .rq{display:block;margin-top:4px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 12.5px/1.3 Inter,sans-serif;font-style:italic;color:var(--uto-color-ink-2);quotes:"\\201C" "\\201D"}
.rmode{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:6px;font:600 12px/1 Inter,sans-serif;white-space:nowrap;border:1px solid;width:max-content}
.rmode .i{width:13px;height:13px}
.rmode.autopilot{color:var(--uto-color-accent);background:var(--uto-color-surface);border-color:var(--uto-color-geist-gray-500)}
.rmode.copilot{color:var(--uto-color-ink);background:transparent;border-color:var(--uto-color-geist-gray-500)}
.rmode.none{color:var(--uto-color-geist-gray-800);border-style:dashed;border-color:var(--uto-color-geist-gray-400)}
.rhold{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;font:600 11px/1 Inter,sans-serif;color:var(--uto-color-accent);border:1px dashed var(--uto-color-geist-gray-500);width:max-content}
.rhold.off{color:var(--uto-color-geist-gray-800);border:0;padding:0;font-weight:500}
.rcards{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:22px;padding:0 7px;border-radius:999px;font:700 12px/1 Inter,sans-serif;color:var(--uto-color-accent);background:var(--uto-color-surface);border:1px solid var(--uto-color-geist-gray-500);width:max-content}
.rcards.zero{color:var(--uto-color-geist-gray-800);background:transparent;border-color:var(--uto-color-geist-gray-300);font-weight:500}
.rago{font-variant-numeric:tabular-nums}.rago b{font-weight:600;color:var(--uto-color-ink)}.rago.none{color:var(--uto-color-geist-gray-800)}
.rcrow .docs{flex-direction:row;flex-wrap:wrap;gap:6px}
.rcrow .docs a{font:500 12px/1 Inter,sans-serif;color:var(--uto-color-accent);text-decoration:none;border-bottom:1px solid var(--uto-color-geist-gray-500);padding-bottom:2px}
.rcrow .docs a:hover{color:var(--uto-color-accent);border-color:var(--uto-color-accent)}
.rcrow .docs .no{font:400 12px/1 Inter,sans-serif;color:var(--uto-color-geist-gray-500)}
@media (max-width:1100px){.rcrow,.rchead{grid-template-columns:minmax(140px,1fr) 108px 100px 84px 52px minmax(120px,1.2fr) 88px 96px;padding:0 16px}.rcrow .val,.rchead .val{display:none}
  .rsys{padding:12px 16px}}
@media (max-width:760px){.rchead{display:none}
  .rsys ol{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:4px}.rsys li{flex:0 0 172px;scroll-snap-align:start}
  .rcrow{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-areas:"who mode" "ch ago" "cards nx" "intake val" "docs docs";row-gap:10px;column-gap:12px;padding:14px 16px}
  .rcrow .who{grid-area:who;flex-direction:row;align-items:center;justify-content:space-between}.rcrow .modec{grid-area:mode;align-items:flex-end}.rcrow .modec .k{display:none}.rcrow .cardc{grid-area:cards}.rcrow .chc{grid-area:ch}
  .rcrow .agoc{grid-area:ago}.rcrow .nxc{grid-area:nx}.rcrow .intc{grid-area:intake}.rcrow .val{grid-area:val;display:flex}.rcrow .docs{grid-area:docs}
  .rcrow .k{display:block;font:600 10.5px/1 Inter,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--uto-color-geist-gray-800)}}`;
  if (!document.getElementById("ee-crm-css")) { const s = document.createElement("style"); s.id = "ee-crm-css"; s.textContent = CRM_CSS; document.head.appendChild(s); }
  const ago = ts => { if (!ts) return null; const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000)); return m < 60 ? m + " min" : m < 2880 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d"; };
  const CH = {sms: "SMS", whatsapp: "WhatsApp", upwork: "Upwork", email: "Email", linkedin: "LinkedIn", rcs: "RCS"};
  // the strip: how one message moves through the roost system, with today's live counts (inbound capture -> roost loop -> mode -> card or send -> channel)
  function strip(sys) {
    if (!sys) return "";
    const esc = EE.esc, chans = Object.entries(sys.channels || {}).map(([k, n]) => `${esc(CH[k] || k)} <b>${n}</b>`).join(" · ") || "none";
    const miss = Object.entries(sys.sources || {}).filter(([, v]) => v !== "ok").map(([k]) => k);
    const step = (n, k, v, w) => `<li><div class="k"><i>${n}</i>${k}</div><div class="v">${v}</div><div class="w">${w}</div></li>`;
    return `<section class="rsys" aria-label="How roosts work"><div class="cap">How roosts work <span>live, last 24 h${miss.length ? " · not readable: " + esc(miss.join(", ")) : ""}</span></div><ol>
      ${step(1, "Inbound capture", `<b>${sys.in24h}</b> messages in`, "SMS, WhatsApp, Upwork and email land in the ledger")}
      ${step(2, "Roost loop", `<b>${sys.drafts24h}</b> drafts written`, "matches the roost, reads its brief, drafts the touch")}
      ${step(3, "Mode", `Copilot <b>${sys.copilot}</b> · Autopilot <b>${sys.autopilot}</b> · Held <b>${sys.held}</b>`, "Hold stops every send; Copilot asks; Autopilot sends")}
      ${step(4, "Card or send", `<b>${sys.cards}</b> reply cards waiting · <b>${sys.sent24h}</b> sent`, "a card waits for Tyler; a send stays in its classes")}
      ${step(5, "Channel", chans, "one send line per roost (the 571)")}
    </ol></section>`;
  }
  function crmRow(x) {
    const {esc, icon} = EE, r = x.roost, c = r.crm || {}, n = r.next;
    const mode = r.mode === "autopilot" ? `<span class="rmode autopilot" title="${esc(MODE.autopilot[1])}">${icon("bot")}Autopilot</span>`
      : r.mode === "copilot" ? `<span class="rmode copilot" title="${esc(MODE.copilot[1])}">${icon("user")}Copilot</span>` : `<span class="rmode none" title="No roost profile yet">No profile</span>`;
    const hold = c.held ? `<span class="rhold" title="Held: nothing sends until intake releases it">Held</span>` : r.crm ? `<span class="rhold off">Live</span>` : "";
    const ch = c.channel ? `${esc(CH[c.channel] || c.channel)}${c.line ? " · " + esc(c.line) : ""}` : r.last?.channel ? esc(CH[r.last.channel] || r.last.channel) : "—";
    const cad = r.crm ? `${c.cadence && c.cadence !== "none" ? esc(c.cadence) : "reply only"}${c.maxPerDay ? " · " + c.maxPerDay + "/day" : ""}` : "";
    const lin = c.lastIn || (r.crm ? null : r.last?.at), lout = c.lastOut;
    const t = (lbl, ts) => `<span class="rago${ts ? "" : " none"}" title="${ts ? esc(EE.exact(ts)) : "none on record"}">${lbl} <b>${ago(ts) || "—"}</b></span>`;
    const next = n ? `${esc(n.what)}${n.due ? ` <span class="m">${esc(dueLabel(n.due))}</span>` : ""}` : c.next ? esc(c.next) : "—";
    const intake = !r.crm ? `<span class="m">—</span>` : c.intake?.at ? `<span>Done</span><span class="m">${esc(EE.day(c.intake.at))}</span>` : `<span class="rhold">Not done</span>`;
    const money = (r.deals || []).find(d => d.amountCents) ? "$" + Math.round(r.deals.find(d => d.amountCents).amountCents / 100).toLocaleString() : null;
    const val = money || c.value || null, goal = c.goal || null;
    // the Brief is the written brief when one exists, else the roost's profile (the brief the roost loop reads every touch)
    const brief = c.brief || c.profile;
    const docs = [brief && `<a href="${esc(brief)}" target="_blank" rel="noopener" title="${esc(c.brief ? "Written brief" : "Roost profile: label, mode, classes, never-list")}">Brief</a>`,
      c.research && `<a href="${esc(c.research)}" target="_blank" rel="noopener">Research</a>`].filter(Boolean).join("") || `<span class="no">none yet</span>`;
    const label = c.label || (EE.TYPE_ALL[x.type] || x.type);
    return `<div data-row="${esc(x.id)}" class="rcrow">
      <div class="c who"><div><span class="nm">${esc(r.name)}</span><span class="lab">${esc(label)}${r.connected && r.status === "roosted" ? ` · <span title="${esc("Hunt closed as roosted: " + (r.connected.via === "held_call" ? "a call was held" : "they replied") + " (HubSpot Connected)")}">Roosted · ${r.connected.via === "held_call" ? "call held" : "replied"}${r.connected.at ? " " + esc(EE.day(r.connected.at)) : ""}</span>` : ""}${c.device ? " · " + esc(c.device.replace(/\s*\(.*\)$/, "")) : ""}</span>${r.last?.said ? `<q class="rq" title="${esc(r.last.said)}">${esc(r.last.said)}</q>` : ""}</div></div>
      <div class="c modec"><span class="k">Mode</span>${mode}${hold}</div>
      <div class="c chc"><span class="k">Channel · cadence</span><span class="t">${ch}</span><span class="m">${cad}</span></div>
      <div class="c agoc"><span class="k">Last touch</span>${t("In", lin)}${t("Out", lout)}</div>
      <div class="c cardc"><span class="k">Reply cards</span><span class="rcards${c.cards ? "" : " zero"}" title="${c.cards ? esc(c.cards + " waiting for Tyler, oldest " + EE.exact(c.oldestCard)) : "none waiting"}">${c.cards || 0}</span></div>
      <div class="c nxc"><span class="k">Next step</span><span class="t" title="${esc(n?.what || c.next || "")}">${next}</span>${c.sent7d ? `<span class="m">${c.sent7d} sent this week</span>` : ""}</div>
      <div class="c intc"><span class="k">Intake</span>${intake}</div>
      <div class="c val"><span class="k">Value · goal</span><span class="t" title="${esc(val || "")}">${esc(val || "—")}</span><span class="m" title="${esc(goal || "")}">${esc(goal || "no goal on record")}</span></div>
      <div class="c docs"><span class="k" style="flex-basis:100%">Docs</span>${docs}</div>
      ${callSlot(r)}
    </div>`;
  }
  function list(rows) {
    rows = rows.filter(inRoosts);
    const calls = window.EECalls ? EECalls.strip("roosts") : "";
    if (!rows.length) return calls + strip(SYSTEM) + `<div class="empty">${EE.icon("client")}No roosts</div>`;
    return calls + strip(SYSTEM) + `<div class="rchead"><span>Roost</span><span>Mode · hold</span><span>Channel · cadence</span><span>Last touch</span><span>Cards</span><span>Next step</span><span>Intake</span><span class="val">Value · goal</span><span>Docs</span></div>` + rows.map(crmRow).join("");
  }
  function bar(rows) {
    rows = rows.filter(inRoosts);
    const {icon} = EE, due = rows.filter(r => r.roost.next?.due && Date.parse(r.roost.next.due) - Date.now() < day).length;
    return `<span class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[13px] text-mute">${icon("client", "!w-3.5 !h-3.5")}<b class="text-ink font-semibold">${rows.length}</b></span>
      <span class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[13px] text-mute">${icon("rec", "!w-3.5 !h-3.5")}<b class="text-pale font-semibold">${due}</b>24 h</span>
      <span class="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-dim">${icon("down", "!w-3.5 !h-3.5")}Due</span>`;
  }
  setInterval(() => document.querySelectorAll(".due[data-due]").forEach(el => { el.className = "due " + dueClass(el.dataset.due); }), 30000);
  return {load, list, row, crmRow, strip, bar, map, pursuit};
})();
window.EERoosts = EERoosts;
