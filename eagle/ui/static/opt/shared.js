// Eagle Eye v2: shared data, brand and icons for the hunts feed.
// Data rule (the owner 11-21): Mohamed is a client now, so his Upwork thread lives in ACCOUNTS > Clients, never in the hunt feed.
// API origin: same-origin behind app.eagleeye.sh (the tunnel routes /api/* to eagle-server); the tailnet API on ra.*.example.net
const EE_API = ["8450", "8460"].includes(location.port) ? location.protocol + "//" + location.hostname + ":8451" : "";   // the dev UI on :8450 talks to its API on :8451; everywhere else same-origin
// TENANT (fleet#6125): the one UI at / is filtered by who is signed in (Better Auth on app.eagleeye.sh -> the server picks their tenant). A person with
// several tenants (the owner) switches with ?tenant=<slug>, remembered per browser; every data call below carries it as ?workspace=.
const EE_TENANT = (() => { try { const q = new URLSearchParams(location.search).get("tenant"); if (q) localStorage.setItem("ee-tenant", q); return q || localStorage.getItem("ee-tenant") || ""; } catch (e) { return new URLSearchParams(location.search).get("tenant") || ""; } })();
// S2c: the owner-only routes (the owner's own files and logs) answer the owner workspace only (owner_scope.py); another workspace (the demo, a tenant) never calls them, so it logs no 403.
const EE_OWNER = !EE_TENANT || ["owner", "utopia"].includes(EE_TENANT);
// Paths ui/server.py itself answers (the Python side of :8450): same-origin, never the TS API on :8451, which 404s them (12-03).
const EE_UI_OWNED = /^\/api\/(money|jobhunt|job-search|systems|kit|calls|active|slo|record\/queue|live_submission|lead-facts|data\/page|universe-link)(\/|\?|$)/;
// Eagle Eye <-> Universe link (Feature #16384; mapping and coverage: docs/products/eagle-eye/UNIVERSE-LINK.md). Owner workspace only. One list call (/api/universe-link/leads)
// gives the lead ids that have a finished video in Universe (the list chip); one call per OPENED lead (/api/universe-link/video-for-lead) gives its Universe page. A 404, an error or a
// Universe that is down draws nothing. Universe -> Eagle Eye: "#last" restores the last lead page or list the owner had open (Back does the same through the hash).
const EE_UV = (() => {
  const ORIGIN = "https://universe.utopiamodels.ai", ids = new Set(), vids = new Map();
  let loaded = null;
  try { if (location.hash === "#last") history.replaceState(null, "", localStorage.getItem("ee-last-hash") || "#leads"); } catch (e) {}
  const keep = () => { try { if (/^#(leads|accounts|hunts)(\/[\w-]+){0,2}$/.test(location.hash)) localStorage.setItem("ee-last-hash", location.hash); } catch (e) {} };
  addEventListener("hashchange", keep); keep();
  const href = (url, id) => { const u = new URL(url || ORIGIN, ORIGIN); u.searchParams.set("from", "eagle-eye"); if (id) u.searchParams.set("lead", id); return u.toString(); };
  const dur = s => { const n = Math.round(Number(s)); return n > 0 ? Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0") : ""; };
  const chip = r => ids.has(String(r.id)) ? `<a class="uvchip" data-uv-chip href="${href(null, r.id)}" title="This lead has a video in Universe" aria-label="Video in Universe"><svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg></a>` : "";
  const decorate = () => { if (!ids.size) return; document.querySelectorAll("#list [data-row]").forEach(el => { if (ids.has(el.dataset.row) && !el.querySelector("[data-uv-chip]")) { const h = chip({id: el.dataset.row}), t = el.querySelector(".l1r") || el.querySelector(".l1"); if (t) t.insertAdjacentHTML("beforeend", h); } }); };
  const load = () => loaded || (loaded = !EE_OWNER ? Promise.resolve() : fetch("/api/universe-link/leads", {credentials: "same-origin"}).then(r => r.ok ? r.json() : null).then(d => { (d?.leads || []).forEach(x => ids.add(x)); decorate(); }).catch(() => {}));
  const video = id => !EE_OWNER || !id ? Promise.resolve(null) : vids.has(id) ? Promise.resolve(vids.get(id)) : fetch("/api/universe-link/video-for-lead?lead=" + encodeURIComponent(id), {credentials: "same-origin"}).then(r => r.ok ? r.json() : null).catch(() => null).then(v => { v = v && v.url ? v : null; vids.set(id, v); return v; });
  // the lead page's Video card: filled from the cache at once, else hidden until Universe answers; no video = no card
  const cardBody = (v, id) => `${v.thumb ? `<a class="uvthumb" href="${href(v.url, id)}"><img src="${EE.esc(v.thumb)}" alt="" loading="lazy"></a>` : ""}<div class="uvmeta"><b>${EE.esc(v.title || "Video")}</b>${dur(v.duration) ? `<span class="ed-dim">${EE.esc(dur(v.duration))}</span>` : ""}</div><a class="uvopen" data-uv-open href="${href(v.url, id)}">Open in Universe</a>`;
  const fill = id => video(id).then(v => { const pr = document.querySelector(`[data-uv-prop="${id}"] .v`); if (pr) pr.innerHTML = v ? `<a class="ed-link" href="${href(v.url, id)}">In Universe</a>` : `<span class="ed-dim">No video yet</span>`; const el = document.querySelector(`[data-uv-card="${id}"]`); if (!el) return; if (!v) { el.remove(); return; } el.querySelector(".ed-body").innerHTML = cardBody(v, id); el.hidden = false; });
  const card = (id, icon) => { if (!EE_OWNER || !id) return ""; const v = vids.get(id); setTimeout(() => fill(id), 0); if (v === null) return "";
    return `<section data-in class="ed-card uvcard" data-card="universe" data-uv-card="${EE.esc(id)}"${v ? "" : " hidden"}><header><span class="ed-ch">${icon}Video</span></header><div class="ed-body">${v ? cardBody(v, id) : ""}</div></section>`; };
  const prop = id => EE_OWNER && id ? `<div class="ed-prop" data-uv-prop="${EE.esc(id)}"><span class="k">Video</span><span class="v"></span></div>` : "";
  return {ORIGIN, load, video, chip, card, prop, decorate, href, ids, vids, fill};
})();
const EE_URL = (u, extra = "") => (EE_UI_OWNED.test(u) ? "" : EE_API) + u + (EE_TENANT || extra ? (u.includes("?") ? "&" : "?") + [EE_TENANT && "workspace=" + encodeURIComponent(EE_TENANT), extra].filter(Boolean).join("&") : "");
const EE = (() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const ago = ts => {
    if (!ts) return "–";
    const s = (Date.now() - Date.parse(ts)) / 1000;
    if (isNaN(s)) return "–";
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m";
    if (s < 86400 * 2) return Math.round(s / 3600) + "h";
    return Math.round(s / 86400) + "d";
  };
  // EVERY time Eagle Eye shows is Eastern (the owner 11-30: "every time in ET, no UTC anywhere"), whatever zone the viewer's device is in.
  // Feeds carry UTC (ISO, Z); fmt() renders it in America/New_York and the label is always "ET".
  const TZ = "Africa/Cairo";   // UTO-13567 (the owner 12-11): ONE time zone, Cairo, in the list and the lead page (was America/New_York, "ET")
  const fmt = (ts, o) => { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString("en-US", Object.assign({timeZone: TZ}, o)); };
  const zone = () => "Cairo";
  const SHORT_DT = {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"};
  const day = ts => ts ? fmt(ts, {month: "short", day: "numeric"}) : "–";
  const exact = ts => ts ? fmt(ts, SHORT_DT) + " Cairo" : "–";
  // the owner 12-07: a job's posted and sent times are Cairo time (the list and the job page); the rest of the app stays Eastern until he says otherwise
  const cairoAt = ts => { const f = (o, d) => new Intl.DateTimeFormat("en-GB", {timeZone: "Africa/Cairo", ...o}).format(d), d = new Date(ts), t = f({hour: "2-digit", minute: "2-digit", hour12: false}, d);
    return f({day: "2-digit", month: "2-digit"}, d) === f({day: "2-digit", month: "2-digit"}, new Date()) ? t : f({day: "numeric", month: "short"}, d) + " " + t; };
  // THE SEND STATE IN PLAIN WORDS (the owner 12-07), one function for the row and the job page: "Video sent", "Sent", "Held: <why>", else null (the row keeps Posted / Building / Recorded).
  const HOLD = {contact_locked: "contact locked", no_verified_contact: "no verified contact", sends_disabled: "sends off", post_too_old: "post too old", scheduled: "scheduled"};
  const sendState = r => {
    const L = r.tl?.letter, vsl = r.tl?.vsl, st = r.st || {}, o = r.outcome, text = (r.timeline || []).find(x => x.key === "posted")?.text_at;
    const textAt = L?.sent_at || text || r.tracker?.sent_at || (o && ["submitted", "sent", "replied"].includes(o.key) ? o.at : null);
    if (st.key === "sent" && (st.video ? st.video.key === "sent" : (vsl?.url || r.tracker?.vsl))) return {key: "video", word: "Video sent", at: st.sent_at || st.video?.at || textAt};
    if (st.key === "sent" || textAt) return {key: "sent", word: "Sent", at: st.key === "sent" ? st.sent_at || textAt : textAt};
    const why = r.review?.status === "stopped" ? r.review.reason : st.why || (r.resume && r.resume.state !== "sent" && r.resume.hold ? HOLD[r.resume.hold] || r.resume.hold : null);
    return why ? {key: "held", word: "Held: " + why, at: null} : null;
  };
  // THE ROW'S TIMELINE (fleet#10562, the owner 12-09): the server rebuilds it from the real ledgers (server/src/timeline.ts: upwork-send, tenant_mail, touches, the job's t{}, the
  // application record) and sends `tl.strip` (<= 4 steps) for a row and `tl.steps` for the page. Nothing is derived here, and no step ever waits on a video or a recording.
  const huntTimeline = r => {
    const S = (r.tlx?.strip || (r.ts ? [{key: "posted", label: "Posted", at: r.ts, state: "done"}] : [])).map(x => ({...x}));
    const done = S.filter(x => x.state === "done" && !x.extra), now = done[done.length - 1];
    if (now) now.now = true;
    return r.tlx?.video_step ? [...S, {...r.tlx.video_step, extra: true}] : S;   // the Video extra step (the owner 12-09): beside the core steps, never `now`
  };
  // midnight Eastern today, as a Date (the "Today" filter)
  const etStartOfToday = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"}).formatToParts(new Date()).map(x => [x.type, x.value]));
    return new Date(Date.now() - ((+p.hour * 60 + +p.minute) * 60 + +p.second) * 1000); };
  const tsIn = s => { const m = String(s || "").match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z/); return m ? m[0] : null; };
  const isMohamed = s => /mohamed/i.test(String(s || ""));
  const jobId = s => /^~\d{10,}/.test(s) ? "job " + s.slice(1, 7) + "…" + s.slice(-4) : s;
  const nice = slug => /^~\d/.test(slug) ? jobId(slug) : slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()).replace(/\bAi\b/g, "AI");

  // lucide icon paths (shadcn/ui's icon set)
  const P = {
    job: '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
    upwork: '<circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/>',
    video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
    reply: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>', up: '<path d="m18 15-6-6-6 6"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
    link: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    rec: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    ask: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
    film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    log: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    script: '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
    client: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    net: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    cmd: '<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/>',
  };
  const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ""}</svg>`;

  const TYPE = {job: "Job post", upwork: "Upwork", egypt_jobs: "Regional jobs"};
  // THE FIVE HUNT TYPES (the owner 12-03): the label every badge and chip shows; a row's `type` stays its look (upwork | job), its `leadSource` is the type. Regional is a market tag, never a type.
  const HUNT_L = {upwork: "Freelance marketplaces", founder: "Job boards", cold_apps: "Job boards", sprint: "Sprint", investor: "Investor", gov_contract: "Government contracts"};   // D3 (12-16): the three lead-source families name the row chip
  // what is BUILT in the one-shot's package (API one_shot_system.state), in plain words + the tap/hover explanation
  const DEMO = {
    "MVP live": {say: "Demo live", ok: true, about: "A Demo built for this lead is published; open it from the lead page."},
    "Working demo": {say: "working Demo", ok: true, about: "A working version runs on sample data (a recorded terminal run), plus the System design diagram."},
    "Diagram only": {say: "System design only", ok: null, about: "Only the System design is built; no Demo yet."},
    "Script only": {say: "script only", ok: null, about: "Only the Video script is written; nothing on screen is built yet."},
    "Not built": {say: "not built", ok: false, about: "The Build is chosen but nothing is built yet."},
  };
  // a hunt whose VSL went out never needed a demo: "Not built" is wrong there
  // 11-30: a one-shot whose video is built (a ready / built / rendered step on its timeline, or ready/sent state) is never "Demo: not built": the package folder
  // has no demo app, but the one-shot itself exists
  const builtStep = r => (r.tl?.steps || []).some(s => ["built", "recorded"].includes(s.key) && (s.state === "done" || s.state === "done_no_time"));
  const demoOf = r => (r.oss.state === "Not built" && (r.vsl === "sent" || r.tl?.vsl?.sent_at))
    ? {say: "none needed, Video sent", ok: true, about: "This lead went out with a Video; no Demo was part of it."}
    : r.oss.state === "Not built" && (builtStep(r) || ["recorded", "sent"].includes(r.st?.key))
    ? {say: "Video built, no Demo", ok: true, about: "The Build video is built and ready; no Demo was part of it."} : DEMO[r.oss.state] || DEMO["Not built"];
  const VSL = ["record", "recorded", "sent"];
  const VSL_L = {record: "Record", recorded: "Recorded", sent: "Sent"};

  // THE ONE TIMELINE of a hunt (the owner 11-30): the server derives Posted, Built, Recorded, Sent from one state (api-v2.md); the row and the page both draw exactly these.
  const steps = r => r.timeline || [];
  // UTO-13567 (the owner 12-11, "these lead rows make no sense"): a Leads row is a lead. Internal and log lines that landed in leads (campaign
  // tallies "MASTER 60 sent, 0 replies | TAILORED ...", event and state words "inbox_reply", "idle") are not leads and never draw.
  // The server drops them too (eagle/server/src/lead_rows.ts); this copy keeps an old cached page clean.
  const JUNK_WORDS = new Set(["idle", "active", "running", "pending", "ok", "error", "none", "null", "undefined", "unknown", "test", "heartbeat", "ping", "noop"]);
  const junkTitle = t => { const s = String(t ?? "").trim();
    return !s || JUNK_WORDS.has(s.toLowerCase()) || /^[a-z0-9]+(?:[_.:][a-z0-9]+)+$/.test(s) || /^(MASTER|TAILORED)\b/.test(s) || /\b\d+ sent,\s*\d+ repl(y|ies)\b/i.test(s) || /\s\|\s*(MASTER|TAILORED)\b/.test(s); };
  const junkRow = h => junkTitle(h?.title ?? h?.target);
  // the owner 12-13 ("why do I have this in my own Eagle Eye?"): the person switcher. Its options never hold a demo or sample workspace (slug "demo" or a
  // name marked "(demo)"; the server already drops workspaces.is_demo for members, eagle/server/src/workspace_list.ts), and on the person's OWN
  // workspace (the first in /api/me, the owner's own first) it is not shown at all. Only while viewing another real tenant (?tenant=<slug>) does
  // it show, so there is a way back. -> {show, cur, options}
  const isDemoWs = w => w.slug === "demo" || /\(demo\)|\bdemo$|\bsample\b|\btest\b/i.test(w.name || "");
  const switcher = (workspaces, tenant, current) => {
    const options = (workspaces || []).filter(w => !isDemoWs(w)), own = options[0]?.slug;
    const cur = tenant && options.some(x => x.slug === tenant) ? tenant : current;
    return {show: options.length > 1 && !!cur && cur !== own, cur, options};
  };
  // ONE PLAIN REASON (the owner 12-11): a row's reason is one short sentence in his words. A raw exception (CalledProcessError, TimeoutError, a
  // driver error, a stack line) becomes what happened; ticket and card ids (UTO-, T-, fleet#, ask, card) and fleet words leave; a reason said twice
  // ("Held: Held: ...", "a · a") is said once. Same rule on the row and the lead page.
  const RAW_ERR = /Traceback|CalledProcessError|TimeoutError|TimeoutExpired|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|WebDriver|webdriver|chromedriver|geckodriver|Selenium|playwright|SessionNotCreated|NoSuchElement|StaleElement|Target closed|returned non-zero exit|exit status \d|Errno|\b[A-Z]\w*(Error|Exception)\b|\bat [\w.$]+ \(|File ".*", line \d/;
  const rawPlain = s => /time(d)? ?out|TimeoutError|TimeoutExpired|ETIMEDOUT/i.test(s) ? "the application timed out"
    : /driver|selenium|playwright|SessionNotCreated|NoSuchElement|StaleElement|Target closed|browser/i.test(s) ? "the browser could not open the application"
    : /ECONNREFUSED|ECONNRESET|ENOTFOUND|connection|network/i.test(s) ? "the job site could not be reached" : "the application hit an error";
  const JARGON = [[/\bthe one-shot will not answer this post\b/gi, "not a fit for what we build"], [/\bno (?:one-shot|Build) (?:will )?answers? this post\b/gi, "not a fit for what we build"],
    [/\bBlocked: the build failed after its retries\b/g, "Not sent: the build failed"], [/\bcontact-hold:\s*/gi, ""], [/\bdeny:held\b/gi, "held"],
    [/\bone[- ]shot( system| job)?s?\b/gi, "build"], [/\bsend_off\b|\bstop_reason\b/gi, ""], [/\bout_of_scope\b/g, "out of scope"], [/\bin_progress\b/g, "in progress"],
    [/\b(?:the )?(?:fleet|Refinery|Eagle Live|take API)\b/gi, ""]];
  const IDS = /\s*[([]?\b(?:UTO|T|[Aa]sk|[Cc]ard|[Ff]leet|ADR|PR)[-#\s]?\d{2,}\b[)\]]?|\s*[([]?#\d{3,}\b[)\]]?|\s*\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\s*\b[Cc]ard [0-9a-f]{6,}\b/g;
  function plain(s) {
    if (s == null) return null;
    let t = String(s).split(/\r?\n/)[0].replace(/\s+/g, " ").trim();
    if (!t) return null;
    if (RAW_ERR.test(t)) { const head = (t.match(/^([A-Z][a-z]+(?: [a-z]+)?):/) || [])[1]; t = (head && !/error/i.test(head) ? head : "Not sent") + ": " + rawPlain(t); }
    for (const [a, b] of JARGON) t = t.replace(a, b);
    t = t.replace(IDS, "").replace(/\(\s*\)|\[\s*\]/g, "").replace(/\s+(see|via|per|from)\s*$/i, "").replace(/^stopped:\s*/i, "").replace(/\s+([,.:;])/g, "$1").replace(/\s{2,}/g, " ").replace(/[:,;·\s-]+$/, "").trim();
    for (let k = 0; k < 3; k++) t = t.replace(/^([A-Za-z][\w ]{0,30}):\s*\1\b:?\s*/i, "$1: ").replace(/[:,;·\s-]+$/, "");   // "Held: Held: x" -> "Held: x"
    const parts = t.split(/\s+[·|]\s+|;\s+/), seen = new Set(); t = parts.filter(p => { const k = p.toLowerCase().trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; }).join(" · ");
    if (t.length > 140) t = t.slice(0, 140).replace(/\s+\S*$/, "") + "…";
    return t ? t[0].toUpperCase() + t.slice(1) : null;
  }
  const plainSteps = a => Array.isArray(a) ? a.map(x => x && x.why ? {...x, why: plain(x.why)} : x) : a;
  // One /api/v2 hunt row -> the row the list and the page draw. Nothing is derived here: the title, state, timeline, activity and facts come from the API.
  function fromV2(h) {
    h = {...h, timeline: plainSteps(h.timeline), state: h.state && h.state.why ? {...h.state, why: plain(h.state.why)} : h.state, review: h.review && h.review.reason ? {...h.review, reason: plain(h.review.reason)} : h.review,
      tl: h.tl ? {...h.tl, strip: plainSteps(h.tl.strip), steps: plainSteps(h.tl.steps)} : h.tl};   // UTO-13567: one plain reason everywhere
    const type = h.kind === "upwork" ? "upwork" : "job", leadSource = h.kind;
    const r = {
      id: h.id, item: h.id, type, leadSource, market: h.market || null, kind: null, lane: type === "upwork" ? "upwork" : "jobs", target: leadSource === "founder" && h.client && h.title && !String(h.title).toLowerCase().includes(String(h.client).toLowerCase()) ? h.client + ": " + h.title : h.title,   // 12-11: a funding lead's row names the company first (MouseCat's signal is the Morphy launch)
      title: h.title, client: h.client, signal: h.client || "",
      ts: h.posted_at, found: h.found_at, subs: [...new Set(h.tags || [])], location: h.location, roleClass: h.employment, logo: h.logo, url: h.url, nums: h.facts || [],
      oneshot: h.demo, vsl: h.vsl_stage, status: h.status, replyCount: h.reply_count, source: h.source, closed: !!h.closed, oss: h.one_shot, job_tag: h.job_tag, jobid: h.job_id, typeLabel: h.type_label || null, buildV: h.build_v ?? null, videoV: h.video_v ?? null, jid4: h.job_id4 || null, nsReason: plain(h.not_sending_reason), stopReason: plain(h.stop_reason),
      tracker: h.tracker, resume: h.resume || null, st: h.state, claim: h.claim || null, timeline: h.timeline, activity: h.activity, raw: h.lag, fit: null, founder: h.founder || null, resumeSent: h.resume_sent || null,
      oneshotJob: h.oneshot || null, warm: h.warm || null, ident: h.ident || null, review: h.review || null, outcome: h.outcome || null,
      tlx: h.tl || null, people: Array.isArray(h.people) ? h.people : [],   // ask 10776: every person reached at the company, each with their own timeline
      campaigns: h.campaigns || null, campaign_why: h.campaign_why || null,   // fleet-u79fj: one aggregate per campaign type (Utopia email, SalesBlaster email, LinkedIn), server/src/campaign_data.ts
      application: h.application === undefined ? undefined : h.application || null, campaignPlan: h.campaign_plan || null, companyProfile: h.company_profile || null,   // Feature #16384: the lead tabs (opt/detail.js) read these from the same payload
      journey: h.journey || null,   // fleet-y9ndz: stage, channel lanes (Utopia vs SalesBlaster email, LinkedIn, Application, Upwork) and dated events (server/src/journey.ts)
      salesblaster: h.salesblaster || null,   // 12-13: SalesBlaster campaigns, each person's sends from SalesBlaster mailboxes, its replies (server/src/salesblaster.ts)
      tl: {primary: h.posted_at ? {kind: "Posted", at: h.posted_at} : {kind: "Lead", at: h.found_at}, found_at: h.found_at, steps: h.timeline, vsl: h.video, letter: h.letter, run: h.build, stuck: h.stuck},
      contact: {name: h.client, ch: type === "upwork" ? ["upwork"] : [], job: h.job_id}, sends: [], repl: [], log: [],
    };
    // the one-shot system names the demo pill (Demo: working version / not built ...); the row's own talk script survives it (T-005173)
    if (r.oss) {
      if (r.oneshot?.file && r.oneshot.ok === true && r.type !== "upwork") r.script = String(r.oneshot.file);
      const d = demoOf(r);
      r.oneshot = r.oss.key ? {kind: d.ok ? "demo" : "video", label: "Demo: " + d.say, about: d.about, ok: d.ok, url: r.oss.url, file: r.oss.package} : null;
    }
    if (h.demo_url) {   // Architect 12-05 (31275): the built demo page (example.com/for/<tag>/) is clickable on the row
      r.demoUrl = h.demo_url;
      r.oneshot = {...(r.oneshot || {}), kind: "demo", label: "Demo page", ok: true, about: "Open the built demo: " + h.demo_url, url: h.demo_url, demoPage: true};
    }
    if (h.demo_views) {   // UTO-8118: the client opened the demo page: a warm-lead signal, with the time of the latest view
      const when = exact(h.demo_views.last_at);
      r.demoViews = h.demo_views;
      r.nums = [["viewed demo", when + (h.demo_views.count > 1 ? " · " + h.demo_views.count + " views" : "")], ...(r.nums || [])];
      if (r.oneshot) r.oneshot = {...r.oneshot, label: r.oneshot.label + " · viewed " + when, about: (r.oneshot.about || "") + " (viewed " + when + ")"};
    }
    return r;
  }
  const build = d => ({rows: (d.items || []).filter(h => !junkRow(h)).map(fromV2), accounts: [], built: d.built || null, page: {total: d.total, more: !!d.next_cursor, cursor: d.next_cursor, ms: d.ms}});

  let DATA = null;
  // ACCOUNTS = replied/booked people from /api/accounts (opt/accounts.js), sorted by due soonest; never the feed's roster rows
  async function accountsInto(D) {
    if (!window.EEAccounts) { D.accounts = D.accounts || LASTACCOUNTS?.rows || []; return; }
    // Opening #accounts directly used to show an empty list when the first read failed (a slow ledger, a cold server): it is read again
    // twice before it gives up, a failed read keeps the last good rows, and a read that lands late repaints the list (UTO-6263).
    for (const wait of [0, 700, 2000]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      try { const r = await window.EEAccounts.load(); LASTACCOUNTS = r; D.accounts = r.rows; D.pipelines = r.pipelines; D.accountsBuilt = r.built; return; } catch (e) { /* try again */ }
    }
    D.accounts = LASTACCOUNTS?.rows || []; D.pipelines = D.pipelines || LASTACCOUNTS?.pipelines || [];
    if (!LASTACCOUNTS) setTimeout(async () => { try { const r = await window.EEAccounts.load(); LASTACCOUNTS = r; D.accounts = r.rows; D.pipelines = r.pipelines; D.accountsBuilt = r.built;
      document.dispatchEvent(new Event("ee:accounts-late")); } catch (e) { /* the next refresh reads it */ } }, 8000);
  }
  let LASTACCOUNTS = null;
  // VIDEOS = the tenant's videos from /api/videos: a hunt row shows the one linked to it, the rest list under Clips; null = not readable
  async function videosInto(D) {
    try { const r = await fetch(EE_URL("/api/videos", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
      D.videos = r.rows || []; } catch (e) { D.videos = null; }
  }
  // PLANS = the living plans + the the owner records queue from /api/clients (opt/plans.js, T-005038); null = not readable
  async function plansInto(D) {
    if (!window.EEPlans) return;
    try { D.plans = await window.EEPlans.load(); } catch (e) { D.plans = null; }
  }
  // JOB HUNT = the one job-hunt pipeline table from /api/job-search (opt/jobhunt.js, UTO-6316); null = not readable
  async function jobhuntInto(D) {
    if (!window.EEJobHunt) return;
    try { D.jobhunt = await window.EEJobHunt.load(); } catch (e) { D.jobhunt = null; }
    if (window.EEColdApps) { try { D.coldapps = await window.EEColdApps.load(); } catch (e) { D.coldapps = null; } }   // 12-13: the Cold apps rows
  }
  // SYSTEMS = the fleet systems catalog from /api/systems (opt/systems.js, UTO-6375); null = not readable
  async function systemsInto(D) {
    if (!window.EESystems) return;
    try { D.systems = await window.EESystems.load(); } catch (e) { D.systems = null; }
  }
  let REPAINT = null;
  function setPlans(d) { if (DATA) DATA.plans = d; if (REPAINT) REPAINT(); }
  // PAGING (the owner 11-30): the server returns 10 hunts per call (/api/feed?page=&size=) with the filters and the search applied; one call opens the page,
  // the next page is read when the user scrolls to the bottom. PAGE = where the list is; a `seq` drops an answer that a newer filter has outdated.
  const PAGE = {cursor: null, size: 30, total: null, more: false, loading: false, seq: 0, ms: null};
  // UTO-17236 (the owner 12-13, "filter for videos recorded and demos built"): two combinable chips on Leads and Accounts, F.hasVideo / F.hasDemo = "1"; the server applies ?has=video,demo
  const hasQS = () => { const h = [F.hasVideo && "video", F.hasDemo && "demo"].filter(Boolean).join(","); return h && "has=" + h; };
  // the owner 12-17 card: the Leads list opens on the LAST 7 DAYS, newest first (the server's own default window); Today, Last 3 days, Last hour and All time are Filter > Posted choices.
  // The default sends no posted/since, so the list and every chip count use the server's 7-day rule (feed.ts selectHuntsAll). Prior art: Linear default views, https://linear.app/docs/custom-views
  const postedQS = () => F.posted && F.posted !== "week" && "posted=" + F.posted;
  const sinceQS = () => F.posted === "today" && "since=" + encodeURIComponent(startOfToday().toISOString());
  const feedQS = cursor => ["limit=" + PAGE.size, cursor && "cursor=" + encodeURIComponent(cursor), F.kind && F.kind !== "deals" && F.kind !== "playbooks" && "kind=" + F.kind, F.market && "market=" + F.market, F.state && F.state !== "active" && "state=" + F.state, F.video && "video=" + F.video, hasQS(), postedQS(), !REVIEW && F.kind !== "playbooks" && "bucket=" + (F.bucket === "not_sending" ? "not_sending" : "sending"), HV.view === "warm" && "warm=1", (HV.view === "active" || F.state === "active") && !Q.q && "active=1",
    sinceQS(), Q.q && "q=" + encodeURIComponent(Q.q)].filter(Boolean).join("&");
  // UTO-13567 (the owner 12-11): a chip's count is the list's own count: the same posted window, state and bucket as feedQS, only the kind (and market) differ,
  // so the chip you are on and the "N leads" counter always say the same number (they used to count open rows over 7 days against a Today list).
  const countQS = (kind, market, bucket) => ["limit=1", kind && "kind=" + kind, market && "market=" + market, F.state && F.state !== "active" && "state=" + F.state, F.video && "video=" + F.video, hasQS(), postedQS(),
    sinceQS(), "bucket=" + (bucket || (F.bucket === "not_sending" ? "not_sending" : "sending"))].filter(Boolean).join("&");
  // /review/ (the owner 12-01 "Build it"): the same list, the same row, holding only the Ready hunts. The queue names them (it is ordered Ready first, oldest first); each is read as a hunt row.
  const REVIEW = /^\/review\b/.test(location.pathname);
  if (REVIEW) { document.documentElement.classList.add("review"); const o = new URLSearchParams(location.search).get("open"); if (o && !location.hash) history.replaceState(null, "", location.pathname + "#leads/" + encodeURIComponent(o)); }
  async function readyHunts() {
    const q = await fetch(EE_URL("/api/v2/queue", "_=" + Date.now()), {cache: "no-store"}).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    const rows = await Promise.all((q.items || []).filter(i => i.status === "ready").map(i => fetch(EE_URL("/api/v2/leads/" + encodeURIComponent(i.id))).then(r => r.ok ? r.json() : null).catch(() => null)));
    const items = rows.filter(Boolean); return {items, total: items.length, next_cursor: null};
  }
  // ACTIVE (the owner 12-06 card #10556, UTO-8685; copy Linear's Active view): "waiting for his take or moving now". The server orders it (/api/v2/leads?active=1, eagle/server feed.ts activeOrder):
  // first the hunts waiting for his take (built, not recorded or sent; newest post first), then the rows that changed in the last 24 h. A row sent and quiet drops to Sent.
  const plainHunts = (qs, bust) => fetch(EE_URL("/api/v2/leads", qs + (bust ? "&_=" + Date.now() : "")), bust ? {cache: "no-store"} : undefined).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  const fetchHunts = (qs, bust) => REVIEW ? readyHunts() : plainHunts(qs, bust);
  const pageInfo = d => { PAGE.counts = d.counts || null; PAGE.total = d.total ?? null; PAGE.more = !!d.next_cursor; PAGE.cursor = d.next_cursor || null; PAGE.ms = d.ms ?? null; };
  async function load() {
    const seq = ++PAGE.seq, t0 = performance.now();
    const d = await fetchHunts(feedQS(null));
    PAGE.first_ms = Math.round(performance.now() - t0);
    const prev = DATA; DATA = build(d); pageInfo(d);
    if (prev) { DATA.accounts = prev.accounts; DATA.pipelines = prev.pipelines; DATA.videos = prev.videos; DATA.plans = prev.plans; DATA.jobhunt = prev.jobhunt; DATA.coldapps = prev.coldapps; }
    window.__eePage = PAGE;
    return DATA;
  }
  // the rest of the page's data (accounts, videos, clients): read after the first rows are on screen, never in front of them
  const extras = () => Promise.all([window.EECalls ? window.EECalls.load() : null, accountsInto(DATA), videosInto(DATA), plansInto(DATA), jobhuntInto(DATA)]).then(r => { if (window.paintPursuit) window.paintPursuit(); return r; });
  async function nextPage() {
    if (!DATA || PAGE.loading || !PAGE.more) return null;
    PAGE.loading = true; const seq = PAGE.seq;
    try {
      const d = await fetchHunts(feedQS(PAGE.cursor));
      if (seq !== PAGE.seq) return null;
      const more = build(d), have = new Set(DATA.rows.map(r => r.id)), rows = more.rows.filter(r => !have.has(r.id));
      DATA.rows = DATA.rows.concat(rows); pageInfo(d);
      return rows;
    } finally { PAGE.loading = false; }
  }

  // brand top bar (kept from the spike) + eye intro
  function brand() {
    return `<div class="brand"><img id="mark" src="/eye.png" alt="Eagle Eye"><div class="word"><b>EAGLE EYE</b><span>Networking machine</span></div></div>`;
  }
  async function ask(lane, q) {
    try {
      const r = await fetch("/api/ask", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({q, lane, person: EE_TENANT || undefined})});
      const j = await r.json();
      return j.answer ? j.answer.replace(/\*\*/g, "") : "–";
    } catch (e) { return "–"; }
  }

  // FILTERS (the owner 11-30): kind, state and posted are applied by the SERVER (/api/feed?kind=&state=&posted=&q=); only a tenant's whole-list feed is filtered here.
  const F = {kind: null, market: null, state: null, posted: null, bucket: null, video: null, hasVideo: null, hasDemo: null, brand: null};   // brand: owner | utopia (the owner 12-18 brand tag; the Accounts Brand chips)   // video: "recorded" = Filter > Video > Recorded (UTO-17238, the owner ask 10931)   // bucket: "not_sending" = Filter > Show > Not working (UTO-10736); null = planned to send + sent
  // UTO-16560 (the owner ask 10416, 12-11: "by default ... I don't want to see any lead that we're not working"): EVERY Leads view (All, Active, Warm, a search, a State
  // filter) asks the server for bucket=sending, so a lead the fleet filtered out, skipped, refused, held or stopped is never on the list he opens; the leads the fleet
  // is not working are one tap away (Filter > Show > Not working), each with its reason. Only /review (the Ready queue) and Playbooks read no bucket.
  const SHOW = [["", "Working"], ["not_sending", "Not working"]];
  // ?kind=<chip> opens Hunts on that kind chip (UTO-6611: the app's eagleeye://hunts?kind=playbooks keeps its query)
  // fleet-loa97: ?kind=startup (the lane's name since 12-14) and ?kind=cold_application are aliases of the stored kinds founder / cold_apps
  const KIND_ALIAS = {startup: "founder", cold_application: "cold_apps"};
  // fleet-wsm5z (the owner 12-14, "select startup and cold apps instead of just startup"): Kind is multi-select. F.kind is a comma list of stored kinds
  // (founder,cold_apps), sent as-is to the server (storedKind splits it, fleet#15617); ?kind=startup,cold_application opens on both.
  { const k = new URLSearchParams(location.search).get("kind"); if (k && /^[a-z_,]{2,60}$/.test(k)) F.kind = k.split(",").filter(Boolean).map(x => KIND_ALIAS[x] || x).join(",") || null; }
  const kindSet = () => String(F.kind || "").split(",").filter(Boolean);
  const toggleKind = v => { const on = new Set(kindSet()), ps = String(v).split(","), all = ps.every(x => on.has(x)); ps.forEach(x => all ? on.delete(x) : on.add(x)); const ix = x => { const i = KINDS.findIndex(([k]) => k.split(",").includes(x)); return i < 0 ? 99 : i; }; F.kind = [...on].sort((a, b) => ix(a) - ix(b)).join(",") || null; };
  const KINDS = [["upwork", "Upwork"], ["founder,cold_apps", "Job boards"], ["gov_contract", "Contracts"]];   // the owner 12-17: cold apps + startup = ONE Job boards kind (stored kinds unchanged)   // UTO-19730: Contracts (SAM.gov notices)
  //   // S2: no Investor chip
  const MARKETS = [["egypt", "Regional"]];   // a market is a tag on a founder or cold_apps row, a filter beside the types (never a type)
  const STATES = [["active", "Active"], ["posted", "Lead"], ["sent", "Contacted"]];   // step 2b: product stages only (no Ready: that is the fleet's build step, those rows read Lead under Active)
  // UTO-17238 (the owner ask 10931, "filter and see leads that have ... videos sent to them"): leads with a video the owner recorded (recorded or sent with the proposal); the server applies it (/api/v2/leads?video=recorded)
  const VIDEO = [["recorded", "Recorded"]];
  const POSTED = [["week", "Last 7 days"], ["3d", "Last 3 days"], ["today", "Today"], ["hour", "Last hour"], ["all", "All time"]];   // Last 7 days is the default (F.posted null; the owner 12-17 card, supersedes 12-11 Today); All time pages through every hunt
  const KIND_OF = {upwork: "upwork", founder: "founder", cold_apps: "cold_apps", sprint: "sprint", investor: "investor", gov_contract: "gov_contract"};
  const KIND_L = HUNT_L;
  // ?q=4198 opens a lookup from a URL. q finds a hunt by the last digits of its Upwork job id, its slug (up-...-4198) or words of its title/company, across ALL rows.
  const QS = new URLSearchParams(location.search);
  // HUNTS saved views (the owner 12-03): Needs me (default) = a VSL built or building, not sent; Waiting on reply = sent, no reply yet; Sent and Posted this week are server filters (F.state / F.posted)
  const HV = {view: "all", ok: r => HV.view === "active" || HV.view === "warm" || F.state === "active" ? true : HV.view === "needs" ? ["recorded", "building"].includes(r.st?.key) : HV.view === "waiting" ? r.st?.key === "sent" && !(r.replyCount > 0) : true,
    set(v) { HV.view = v; F.state = v === "sent" ? "sent" : v === "active" ? "active" : null; F.posted = null;   /* Last 7 days is the default window */ }};
  // ?view=<saved view> opens Hunts on that view, e.g. /?kind=upwork&view=sent = the latest Upwork sends, newest first (UTO-12719, the owner ask 6643)
  { const v = QS.get("view"); if (["active", "warm", "needs", "waiting", "sent", "week"].includes(v)) HV.set(v); }
  // ACCOUNTS chips (step 2b): All / Clients / Replies owed / Open deals; personal groupings (owner, close friend) are Utopia's own workspace view, not product chips. Prospects are open deals: they live in Hunts, never here (the owner 12-01 cards, 12-03).
  const RGROUP = {client: "client"};
  // Replies owed (the owner card 12-06, UTO-8685; was the Money tab's list): everyone waiting on a reply from the owner, account or prospect, oldest first
  const owedAt = x => Date.parse(x.account?.last?.at || x.account?.next?.due || 0) || 0;
  const RV = {chip: "all", owed: x => x.account?.next?.what === "Reply", ok: x => RV.chip === "owed" ? RV.owed(x) : x.account?.view === "accounts" && (RV.chip === "all" || RGROUP[x.account?.type] === RV.chip),
    rows: all => RV.chip === "owed" ? all.filter(RV.ok).sort((a, b) => owedAt(a) - owedAt(b)) : all.filter(RV.ok)};
  // People: a row's label and its last-activity time (an account's last message, a lead's posted time)
  const PEOPLE_LABEL = {client: ["client", "Client"], warm_prospect: ["prospect", "Prospect"], prospect: ["prospect", "Prospect"]};
  const peopleLabel = x => { const [key, label] = x.account ? PEOPLE_LABEL[x.account.type] || ["contact", "Contact"] : ["lead", "Lead"]; return {key, label}; };
  const PV = {chip: "all"};
  const peopleAt = x => Date.parse(x.account ? (x.account.last?.at || x.account.connected?.at || 0) : (x.ts || 0)) || 0;
  const prospectRows = rows => (rows || []).filter(x => ["leads", "hunts"].includes(x.account?.view));   // a person with an open deal: a Leads row (the server still tags it view "hunts", eagle/server/src/accounts.ts; UTO-13609)
  const Q = {q: (QS.get("q") || "").trim()};
  const slugOf = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const hay = r => { const id = String(r.jobid || r.raw?.job || r.contact?.job || (String(r.url || "").match(/~0\d{10,}/) || [""])[0] || "").replace(/\D/g, "");
    return {id, text: [r.target, r.signal, r.title, r.job_tag, r.contact?.name, r.url, r.item, slugOf(r.title || r.signal) + "-" + (r.job_tag || id.slice(-4))].join(" ").toLowerCase()}; };
  const qMatch = r => { const h = hay(r), q = Q.q.toLowerCase(); if (!q) return true;
    const tail = (q.match(/-(\d{3,})$/) || [])[1];                                   // a slug "up-...-4198": its job-id digits
    if (tail && h.id.endsWith(tail)) return true;
    return q.split(/\s+/).every(t => /^\d+$/.test(t) ? (h.id.endsWith(t) || String(r.job_tag || "").endsWith(t)) : h.text.includes(t)); };
  const startOfToday = etStartOfToday;
  const postedSince = () => F.posted === "hour" ? Date.now() - 36e5 : F.posted === "3d" ? Date.now() - 3 * 864e5 : F.posted === "today" ? startOfToday().getTime() : F.posted === "all" ? null : Date.now() - 7 * 864e5;
  const filtered = () => !!(F.kind || F.market || F.state || F.video || F.hasVideo || F.hasDemo || (F.posted && F.posted !== "week"));
  // the whole-list fallback (a tenant feed with no page block): the same filters in the page
  const kindOk = r => (!F.kind || kindSet().includes(r.leadSource)) && (!F.market || r.market === F.market);
  const match = r => kindOk(r) && (!F.state || F.state === "active" || (r.st?.key === F.state)) && (postedSince() == null || Date.parse(r.ts) >= postedSince()) && (!F.video || ["recorded", "sent"].includes(r.st?.video?.key)) && (!F.hasVideo || r.st?.video?.key === "sent") && qMatch(r);
  const facets = kindOk;
  const STATUS = [];

  // full-page open: the page is already rendered from the row's data (optimistic); it appears with a plain 160 ms ease-out fade + 8 px slide, inside a
  // View Transition where the browser has them. No shape reveal. prefers-reduced-motion: instant. The page is position:fixed, so nothing shifts.
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const EASE = {duration: 160, easing: "cubic-bezier(.2,.8,.2,1)"};
  function openFrom(rowEl, page) {
    const show = () => {
      page.hidden = false;
      page.scrollTop = 0;
      document.documentElement.classList.add("ee-open");          // lock the list behind; keys + wheel go to the page
      page.tabIndex = -1; page.focus({preventScroll: true});
    };
    if (calm()) { show(); return; }
    if (document.startViewTransition) { document.startViewTransition(show); return; }
    show();
    page.animate([{opacity: 0, transform: "translateY(8px)"}, {opacity: 1, transform: "none"}], EASE);
  }
  function close(page, rowEl) {
    const done = () => { page.hidden = true; };
    document.documentElement.classList.remove("ee-open");
    if (document.activeElement === page) page.blur();
    if (page.hidden) return;
    if (calm()) { done(); return; }
    if (document.startViewTransition) { document.startViewTransition(done); return; }
    page.animate([{opacity: 1}, {opacity: 0}], {duration: 120, easing: "ease-out"}).finished.then(done, done);
  }
  // hover / touch prefetch: the lead page's record is requested before the click lands (opt/detail.js listens)
  document.addEventListener("pointerover", e => { const r = e.target.closest && e.target.closest("[data-row]"); if (r) document.dispatchEvent(new CustomEvent("ee:prefetch", {detail: r.dataset.row})); }, {passive: true});
  function streamIn(els) {
    const M = window.Motion;
    if (!M || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    M.animate(els, {opacity: [0, 1], y: [-14, 0]}, {delay: M.stagger(.045), duration: .35, easing: [.2, .8, .2, 1]});
  }

  const ICON = {application: "send", job: "job", upwork: "upwork", client: "client", network: "net",
    prospect: "client", warm_prospect: "client", friend: "net", close_friend: "net", owner: "client"};
  const TYPE_ALL = {application: "Application", job: "Job post", upwork: "Upwork", client: "Client", network: "Network",
    prospect: "Prospect", warm_prospect: "Warm prospect", friend: "Friend", close_friend: "Close friend", owner: "Owner"};

  // one controller for all three options: tabs, filters, popovers, open/close, ask
  function app(o) {
    let view = location.hash.includes("settings") ? "settings" : location.hash.includes("accounts") ? "accounts" : "leads", rowEl = null, pushed = false, listY = 0;   // UTO-8685: two tabs, Leads (opens on Active) and Accounts; an old #money or #hunts link opens Leads (the owner 12-06 #10556)
    const huntRows = () => DATA.rows.filter(HV.ok);   // the server filtered the page by kind / Sent / week; Needs me and Waiting on reply are cut here
    const accountRows = () => RV.rows(DATA.accounts);
    // People (fleet-4gen / fleet-htkd): the leads on the list and every account in ONE list, newest activity first; each row carries its label (Lead, Client, Prospect, Contact)
    const peopleAll = () => DATA.rows.filter(HV.ok).concat(DATA.accounts).sort((a, b) => peopleAt(b) - peopleAt(a));
    const peopleRows = () => peopleAll().filter(x => PV.chip === "all" || peopleLabel(x).key === PV.chip);
    const rowsFor = () => view === "leads" ? huntRows() : view === "settings" ? [] : accountRows();
    const LINKED = [];   // hunts opened by a deep link that the list's page does not hold (older than 7 days, unfit, or past page 1)
    const find = id => DATA.rows.concat(DATA.accounts, LINKED).find(r => r.id === id);
    // DEEP LINK (fleet#2097): ?hunt=<slug | job number | hunt id> or #hunts/<hunt id> opens that hunt's own page, found by the server, whatever the list shows
    async function linkHunt(key) {
      if (!key || /^R-/.test(key) || find(key)) return find(key) ? key : null;
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
      try {
        const d = await fetch(EE_URL(uuid ? "/api/v2/leads/" + key : "/api/v2/leads", uuid ? "" : "limit=5&q=" + encodeURIComponent(key))).then(r => r.ok ? r.json() : null);
        const items = uuid ? (d ? [d] : []) : (d?.items || []), it = items.find(x => x.oneshot?.slug === key) || items[0];
        if (!it) return null;
        const row = build({items: [it]}).rows[0]; if (!row) return null;
        if (!find(row.id)) LINKED.push(row);
        return row.id;
      } catch (e) { return null; }
    }
    // WINDOWED LIST (UTO-7172; the clusterize.js / @tanstack/virtual pattern): the hunts list keeps every row in DATA.rows (open(), prev/next and
    // deep links index huntRows()), but the DOM holds only the rows on screen plus BUF above and below, between two spacers whose heights stand in
    // for the rest. Row heights are measured once rendered (an unmeasured row counts as the average). The window moves in steps of STEP rows,
    // and a move adds and drops rows at its edges: a row still in the window is never rebuilt (its playing video keeps playing).
    const W = {on: false, rows: [], start: 0, end: 0, h: new Map(), est: 110, top: null, bot: null, raf: 0};
    const BUF = 15, STEP = 10, FIRST = 30;
    const sig = r => JSON.stringify(r);
    const hOf = r => W.h.get(r.id) || W.est;
    const sum = (a, b) => { let y = 0; for (let k = a; k < b; k++) y += hOf(W.rows[k]); return y; };
    function range() {
      const n = W.rows.length, y0 = -W.top.getBoundingClientRect().top, y1 = y0 + innerHeight;
      let y = 0, i = 0; while (i < n && y + hOf(W.rows[i]) < y0) y += hOf(W.rows[i++]);
      let j = i; while (j < n && y < y1) y += hOf(W.rows[j++]);
      return [Math.max(0, Math.floor((i - BUF) / STEP) * STEP), Math.min(n, Math.ceil((j + BUF) / STEP) * STEP)];
    }
    const rowEls = () => { const out = []; for (let n = W.top.nextElementSibling; n && n !== W.bot; n = n.nextElementSibling) if (n.dataset.row) out.push(n); return out; };
    // the browser's scroll anchoring would pin a spacer (the list opts out: overflow-anchor none); instead the first row on screen that
    // stays in the DOM keeps its place when the spacers are re-sized, so a corrected height never makes the rows under the reader jump
    function steady(fn) {
      let anchor = null, at = 0;
      for (const el of rowEls()) { const r = el.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) { anchor = el; at = r.top; break; } }
      fn();
      if (anchor && anchor.isConnected) { const d = anchor.getBoundingClientRect().top - at; if (Math.abs(d) >= 1) scrollBy(0, d); }
    }
    function measure() {
      rowEls().forEach(el => { const hh = el.offsetHeight; if (hh) W.h.set(el.dataset.row, hh); });
      if (W.h.size) { let t = 0; W.h.forEach(v => { t += v; }); W.est = Math.round(t / W.h.size); }
      W.top.style.height = sum(0, W.start) + "px"; W.bot.style.height = sum(W.end, W.rows.length) + "px";
    }
    // the rows [s, e) between the spacers: a row whose data is unchanged keeps its node, a changed or new one is built from o.rowHTML
    function sync(s, e, fresh) {
      const have = new Map(rowEls().map(el => [el.dataset.row, el])), want = [], made = [];
      for (let k = s; k < e; k++) { const r = W.rows[k], sg = sig(r), el = have.get(r.id);
        if (el && el._sig === sg) { want.push(el); have.delete(r.id); continue; }
        const t = document.createElement("template"); t.innerHTML = o.rowHTML(r, view).trim();
        const nu = t.content.firstElementChild; nu._sig = sg; want.push(nu); made.push(nu); }
      steady(() => {
        have.forEach(el => el.remove());
        let cur = W.top.nextElementSibling;
        for (const el of want) { if (el === cur) cur = cur.nextElementSibling; else W.bot.parentNode.insertBefore(el, cur); }
        W.start = s; W.end = e;
        measure();
      });
      if (made.length && window.paintVideos) window.paintVideos();
      const M = window.Motion;
      if (fresh && fresh.size && M && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        made.filter(el => fresh.has(el.dataset.row)).forEach(el => { el.classList.add("fresh"); M.animate(el, {opacity: [0, 1], y: [-16, 0]}, {duration: .45, easing: [.2, .8, .2, 1]}); });
    }
    function update(fresh) {
      if (!W.on || !W.top.isConnected) return;
      W.rows = rowsFor();
      const [s, e] = range();
      if (fresh || s !== W.start || e !== W.end) sync(s, e, fresh); else steady(measure);
    }
    const onScroll = () => { if (!W.on || W.raf || document.hidden) return; W.raf = requestAnimationFrame(() => { W.raf = 0; update(); }); };
    addEventListener("scroll", onScroll, {passive: true}); addEventListener("resize", onScroll, {passive: true});
    function paint(anim, keepBar) {
      document.body.dataset.view = view;
      document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === view));
      const all = rowsFor(), win = view === "leads" && !!o.rowHTML && all.length > 0;
      o.list.innerHTML = o.renderList(view, win ? all.slice(0, FIRST) : all, all);
      W.on = false; o.list.style.overflowAnchor = "";
      const els = win ? [...o.list.children].filter(e => e.dataset.row) : [];   // the list's own rows (the Deals block below holds account rows of its own)
      if (els.length && els[0].dataset.row === all[0].id) {   // the plain hunt rows (not Deals / Cold apps / Playbooks, which render their own blocks)
        W.top = document.createElement("div"); W.top.setAttribute("data-win-top", ""); W.top.setAttribute("aria-hidden", "true");
        W.bot = document.createElement("div"); W.bot.setAttribute("data-win-bot", ""); W.bot.setAttribute("aria-hidden", "true");
        els[0].before(W.top); els[els.length - 1].after(W.bot);
        W.rows = all; W.start = 0; W.end = els.length; W.on = true; o.list.style.overflowAnchor = "none";
        els.forEach((el, k) => { el._sig = sig(all[k]); });
        measure(); update();
      }
      if (o.bar && !keepBar) o.bar.innerHTML = o.renderBar(view);
      if (anim) streamIn(o.list.querySelectorAll("[data-row]"));
      watch();
    }
    // infinite scroll: a sentinel under the last row asks for the next 10 when it comes within 160 px of the screen
    let io = null;
    function watch() {
      if (io) io.disconnect();
      const s = o.list.querySelector("[data-sentinel]"); if (!s || !("IntersectionObserver" in window)) return;
      io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, {rootMargin: "0px 0px 160px 0px"});
      io.observe(s);
    }
    async function more() {
      if (view !== "leads") return;
      const s = o.list.querySelector("[data-sentinel]"); if (s) s.dataset.loading = "1";
      let rows = null; try { rows = await nextPage(); } catch (e) {}
      if (rows && rows.length && W.on) { const t = o.list.querySelector("[data-sentinel]"); if (t) t.outerHTML = o.sentinel ? o.sentinel() : ""; update(); }
      else if (rows && rows.length && o.appendRows) o.appendRows(rows); else if (o.list.querySelector("[data-sentinel]")) { const t = o.list.querySelector("[data-sentinel]"); t.outerHTML = o.sentinel ? o.sentinel() : ""; }
      watch();
      if (rows && rows.length && PAGE.more) { const t = o.list.querySelector("[data-sentinel]"); if (t && t.getBoundingClientRect().top < innerHeight + 160) more(); }
    }
    // a new filter or search: page 1 again from the server, the list repainted (the search box keeps focus: the bar is left alone)
    // a failed fetch says so in one line above the list; it never fails silently (fleet RC6)
    const note = m => { let n = document.querySelector("[data-load-error]");
      if (!m) { if (n) n.remove(); return; }
      if (!n) { n = document.createElement("div"); n.setAttribute("data-load-error", ""); n.className = "meta"; n.style.cssText = "color:var(--ds-red-900);padding:8px 16px"; o.list.parentNode.insertBefore(n, o.list); }
      n.textContent = m; };
    const why = e => String((e && e.message) || e).slice(0, 80);
    async function reload(keepBar) {
      const seq = PAGE.seq + 1;
      try { await load(); note(null); } catch (e) { note("Could not load this filter or search (" + why(e) + "): the list below is the previous one, not this filter."); return; }
      if (seq !== PAGE.seq) return;
      paint(false, keepBar); if (o.onTotal) o.onTotal(); extras().then(() => { if (view === "leads") { if (F.kind === "cold_apps") paint(false, true); if (window.paintVideos) window.paintVideos(); } else paint(false); }).catch(() => {});
    }
    function open(id, el) {
      const r = find(id); if (!r) return;
      // the owner 12-11: an account opens on its own page, one tab per message thread (ui/account-web, served at /account/); a deep link replaces itself so Back never loops
      if ((view === "accounts" || view === "people") && r.account) { location[location.hash.includes(id) ? "replace" : "assign"]("/account/?a=" + encodeURIComponent(String(r.account.accountId || id.replace(/^R-/, "")))); return; }   // every account route, row click, deep link or arrow: the record page; no old detail view remains
      rowEl = el || o.list.querySelector(`[data-row="${id}"]`);
      const list = view === "leads" || (view === "people" && !r.account) ? huntRows() : accountRows();
      o.page.innerHTML = o.renderDetail(r, {view, idx: list.findIndex(x => x.id === id) + 1, n: list.length, prev: list[list.findIndex(x => x.id === id) - 1]?.id, next: list[list.findIndex(x => x.id === id) + 1]?.id});
      if (o.page.hidden) listY = scrollY;   // the list's place, put back on close
      if (/^#\w+\/./.test(location.hash)) history.replaceState(null, "", "#" + view + "/" + id + ((location.hash.match(/^#\w+\/([\w-]+)(\/[\w-]+)$/) || [])[1] === id ? location.hash.match(/(\/[\w-]+)$/)[1] : ""));   // next / prev swap the entry
      else { history.pushState(null, "", "#" + view + "/" + id); pushed = true; }                    // one entry per open: browser Back closes the page
      openFrom(rowEl, o.page);
    }
    function shut() {
      if (o.page.hidden) return;
      if (pushed && location.hash.includes("/")) { pushed = false; history.back(); return; }   // the hashchange it fires closes the page
      pushed = false;
      close(o.page, rowEl && rowEl.isConnected ? rowEl : o.list.querySelector(`[data-row="${(location.hash.split("/")[1] || "")}"]`));
      if (location.hash.includes("/")) history.replaceState(null, "", "#" + view);
      setTimeout(() => scrollTo(0, listY), 0);
    }
    document.addEventListener("click", e => {
      const t = e.target.closest("[data-tab]:not(.ed-tab)");   // UTO-19606: the lead page's own tabs (Overview / Resume / Proposal / Post, opt/detail.js) are not the app's views; taking them closed the page onto an empty list
      if (t && REVIEW) { location.href = "/#" + t.dataset.tab; return; }
      if (t) { view = t.dataset.tab; close(o.page, null); history.replaceState(null, "", "#" + view); paint(true); if (view !== "leads") extras().then(() => paint(false)).catch(() => {}); return; }
      const pop = e.target.closest("[data-pop]");
      const inPop = !pop && e.target.closest("[data-popbody]");   // a tap inside an open menu keeps it open (a filter choice re-renders it, still open)
      if (!inPop) document.querySelectorAll("[data-popbody]").forEach(b => { if (!pop || b.dataset.popbody !== pop.dataset.pop) b.hidden = true; });
      if (pop) { const b = document.querySelector(`[data-popbody="${pop.dataset.pop}"]`); if (b) b.hidden = !b.hidden; return; }
      const f = e.target.closest("[data-f]");
      if (f) { const k = f.dataset.f, v = f.dataset.v || null; if (k === "kind" && v) toggleKind(v); else F[k] = F[k] === v ? null : v; if (k === "kind" && !kindSet().includes("cold_apps")) F.market = null;   // Kind is multi-select (fleet-wsm5z); Regional is a filter inside Cold apps only
        const was = !!document.querySelector("[data-popbody]:not([hidden])"); o.bar.innerHTML = o.renderBar(view);
        document.querySelectorAll("[data-popbody]").forEach(b => { b.hidden = !was; }); reload(true); return; }
      const go = e.target.closest("[data-go]");
      if (go) { open(go.dataset.go); return; }
      const c = e.target.closest("[data-close]");
      if (c) { shut(); return; }
      const r = e.target.closest("[data-row]");
      if (r && !e.target.closest("a,button,video,input,select,summary")) open(r.dataset.row, r);
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape") shut();
      else if (e.key === "Enter" && e.target.matches && e.target.matches("[data-row]") && !e.target.matches("a,button,input,select,summary")) { e.preventDefault(); open(e.target.dataset.row, e.target); } });   // Enter on a focused row opens it, like a click
    document.addEventListener("ee:accounts-late", () => { if (view === "accounts" && o.page.hidden) paint(false); });
    // a hash typed or linked (#plans, #accounts, #leads, #leads/<id>; an old #hunts link reads as #leads) goes where it says, whatever is open (the lead page used to stay up over the other tabs)
    addEventListener("hashchange", () => {
      const m = location.hash.match(/^#(leads|hunts|accounts|settings)(?:\/([\w-]+))?/); if (!m && !o.page.hidden) { shut(); return; }   // Back to the bare URL closes the page
      if (!m || !DATA) return;
      const mv = m[1] === "hunts" ? "leads" : m[1];   // UTO-13352: #hunts is the old name of #leads
      if (mv !== view) { view = mv; close(o.page, null); paint(true); if (view !== "leads") extras().then(() => paint(false)).catch(() => {}); }
      else if (!m[2]) shut();
      else if (!rowEl || o.page.hidden) open(m[2]);
    });
    document.addEventListener("submit", async e => {
      const f = e.target.closest("form[data-ask]"); if (!f) return;
      e.preventDefault();
      const q = f.q.value.trim(), out = f.querySelector("[data-ans]") || f.parentElement.querySelector("[data-ans]");
      if (!q || !out) return;
      out.hidden = false; out.textContent = "…";
      out.textContent = await ask(f.dataset.ask, q);
    });
    (async () => {
      if (o.bar) o.bar.innerHTML = o.renderBar(view);   // the search box and Filter are there before the first rows
      try { await load(); } catch (e) { note("Could not load the leads (" + why(e) + "): reload the page to try again."); return; }
      paint(true); if (o.onTotal) o.onTotal();
      if (view !== "leads") await extras();
      if (view !== "leads") paint(false); else extras().then(() => { if (F.kind === "cold_apps") paint(false, true); if (window.paintVideos) window.paintVideos(); }).catch(() => {});
      const sp = new URLSearchParams(location.search), hk = sp.get("lead") || sp.get("hunt");   // ?lead= (UTO-13352); ?hunt= is its old name, still read
      if (hk) { const id = await linkHunt(hk.trim()); if (id) history.replaceState(null, "", location.pathname + location.search.replace(/[?&](?:lead|hunt)=[^&]*/g, "").replace(/^&/, "?") + "#leads/" + id); }
      const m = location.hash.match(/#(?:leads|hunts|accounts|people)\/([\w-]+)/);
      if (m) {
        // For accounts links, wait for accounts data to load
        if (m[1] === "accounts") {
          await new Promise(resolve => {
            const check = setInterval(() => {
              if (DATA && DATA.accounts && DATA.accounts.length > 0) {
                clearInterval(check);
                resolve();
              }
            }, 100);
            setTimeout(() => clearInterval(check), 3000); // timeout after 3 seconds
          });
          const id = find(m[1]);
          if (id) open(id);
        } else {
          await linkHunt(m[1]);
          const id = find(m[1]);
          if (id) open(id);
        }
      }
      // a link to a Hunts person (R-<account id>) waits for the accounts, which load after the first paint on the Hunts tab (fleet#9128)
      const tryOpen = n => find(m[1]) ? open(m[1]) : n > 0 && setTimeout(() => tryOpen(n - 1), 500);
      if (m) setTimeout(() => tryOpen(30), 500);
    })();
    // typing in the search box asks the server for page 1 of the matches (after a short pause); the URL carries ?q=
    let qt = null;
    function search(v) {
      Q.q = String(v || "").trim(); const u = new URL(location.href); Q.q ? u.searchParams.set("q", Q.q) : u.searchParams.delete("q"); u.searchParams.delete("all");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
      clearTimeout(qt); qt = setTimeout(() => reload(true), 220);
    }
    // LIVE, NO POLLING (11-22; the owner: live updates, no polling, no manual refresh). The server pushes every write
    // over SSE (/api/stream: INSERT events -> pg_notify -> one LISTEN -> this socket). Any event (a burst = one refresh)
    // re-reads the feed: new rows stream in on top, changed rows repaint in place. Each (re)connect resyncs once, so a
    // dropped link never leaves the page stale; EventSource reconnects by itself.
    const live = window.__eeLive = {events: 0, refreshes: 0, at: 0, last: "", state: "connecting"};
    async function refresh() {
      if (PAGE.loading) return;
      try {
        const seq = PAGE.seq, d = await fetchHunts(feedQS(null), true);
        if (seq !== PAGE.seq) return;
        const next = build(d), old = new Map(DATA.rows.map(r => [r.id, sig(r)]));
        await accountsInto(next); await videosInto(next); await plansInto(next); await jobhuntInto(next);
        live.refreshes++; live.at = Date.now();
        if (REVIEW) {   // the Ready list is the whole list: a hunt that is sent or stopped leaves it
          const was = JSON.stringify(DATA.rows.map(sig)); DATA.rows = next.rows; DATA.videos = next.videos; DATA.plans = next.plans; PAGE.total = next.rows.length;
          if (was !== JSON.stringify(next.rows.map(sig))) { paint(false, true); if (o.onTotal) o.onTotal(); }
          return;
        }
        // page 1 again: new rows go on top, a changed row is replaced where it is, everything the user has scrolled past stays
        // the list is in status order (Ready > Building > Found > Sent > Stopped): page 1 as the server now orders it leads, the rows scrolled past stay below it in their order
        const by = new Map(next.rows.map(r => [r.id, r]));
        const fresh = next.rows.filter(r => !old.has(r.id));
        const was = DATA.rows.map(r => r.id).join();
        const changed = DATA.rows.some(r => by.has(r.id) && old.get(r.id) !== sig(by.get(r.id)));
        DATA.rows = next.rows.concat(DATA.rows.filter(r => !by.has(r.id)));
        const reordered = DATA.rows.map(r => r.id).filter(id => old.has(id)).join() !== was;
        const onlyTop = fresh.length > 0 && DATA.rows.slice(0, fresh.length).every(r => !old.has(r.id)) && !reordered; DATA.accounts = next.accounts; DATA.pipelines = next.pipelines; if (window.paintPursuit) window.paintPursuit(); DATA.videos = next.videos; DATA.plans = next.plans; DATA.built = next.built;
        PAGE.total = d.total ?? PAGE.total;
        if (o.page && !o.page.hidden) return;
        if (view === "accounts" || view === "people") { paint(false); return; }
        if (W.on) { if (fresh.length || changed || reordered) update(new Set(fresh.map(r => r.id))); return; }   // windowed: only the changed and new rows in the window are built
        if (reordered || changed || !o.addRows || (fresh.length && !onlyTop)) { if (fresh.length || changed || reordered) paint(false, true); return; }   // a status change moves the row; an unchanged list is never touched
        if (fresh.length) o.addRows(view, fresh);
      } catch (e) {}
    }
    live.refresh = () => { clearTimeout(soon); soon = setTimeout(refresh, 250); };   // a claim / undo / record click re-reads the rows' one state (UTO-4758)
    let soon = null;
    let stale = false;   // a live event while the tab is hidden waits: one refresh when it is shown again
    const kick = ev => { live.events++; live.last = ev && ev.type || ""; if (document.hidden) { stale = true; return; } clearTimeout(soon); soon = setTimeout(refresh, 250); };
    document.addEventListener("visibilitychange", () => { if (!document.hidden && stale) { stale = false; clearTimeout(soon); soon = setTimeout(refresh, 250); } });
    if (window.EventSource) {
      const es = new EventSource(EE_URL("/api/stream"));
      let first = true;
      es.addEventListener("ready", () => { live.state = "live"; if (!first) { clearTimeout(soon); soon = setTimeout(refresh, 250); } first = false; });
      es.onerror = () => { live.state = "reconnecting"; };
      es.onmessage = kick;
      // SSE named events reach only a listener of that exact name: every type the server writes (rest.ts `${noun}.${verb}`
      // and the custom ones) is registered here
      const NOUNS = ["video", "item", "company", "person", "account", "touch", "reply", "recording", "one_shot", "one_shot_system", "next_step", "lead_source", "viewer", "event"];
      const VERBS = ["created", "updated", "deleted", "restored"];
      const EXTRA = ["item.found", "item.qualified", "item.merged", "fact.applied", "touch.queued", "touch.sent", "touch.opened", "touch.watched",
                     "touch.cancelled", "reply.received", "recording.final", "one_shot.ready", "resync"];
      for (const t of new Set([...NOUNS.flatMap(n => VERBS.map(v => n + "." + v)), ...EXTRA])) es.addEventListener(t, kick);
    }
    return {open, shut, paint, reload, search, more};
  }

  // S2: the product names where a lead is, never the fleet's build step (Building / Prepared / Recorded are the line's own work, so they read Found)
  // Step 2b: the product stages are Found, Contacted, Replied (then Interview, Offer...), derived from the existing state words, never a new fact
  const stageLabel = l => { const s = String(l || ""); return /^(building|posted|prepared|recorded|queued|ready|built|target|found)$/i.test(s) ? "Lead" : /^applied$/i.test(s) ? "Applied" : /^(sent|submitted|video sent|text sent)$/i.test(s) ? "Contacted" : /^call booked$/i.test(s) ? "Meeting" : s; };
  // Step 2b: the fleet's own next-step wording read in product words ("Unblock: retry" -> "Retry", "Wait; follow up Dec 14" -> "Follow up Dec 14", a fleet card -> "Review")
  const nextWord = w => { const s = String(w ?? "").replace(/\s*\(video optional[^)]*\)/i, "").trim();
    let m; if ((m = /^Unblock:\s*(.*)$/i.exec(s))) return /^retry$/i.test(m[1]) ? "Retry" : "Needs attention";
    if ((m = /^Wait;\s*follow up\s*(.*)$/i.exec(s))) return "Follow up " + m[1];
    if (/^Answer card:/i.test(s)) return "Review"; return s; };
  return {kindSet, toggleKind, hasQS, SHOW, stageLabel, nextWord, REVIEW, plain, junkRow, switcher, isDemoWs, countQS, cairoAt, sendState, huntTimeline, steps, DEMO, demoOf, app, ICON, TYPE_ALL, $, esc, ago, day, exact, zone, fmt, SHORT_DT, TZ, icon, TYPE, VSL, VSL_L, STATUS, F, HV, RV, PV, peopleLabel, peopleAt, prospectRows, Q, KINDS, MARKETS, HUNT_L, STATES, POSTED, VIDEO, KIND_L, KIND_OF, PAGE, facets, match, filtered, load, setPlans, brand, ask, openFrom, close, streamIn, get data() { return DATA; }};
})();
