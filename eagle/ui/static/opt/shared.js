// Eagle Eye v2: shared data, brand and icons for the hunts feed.
// Data rule (Tyler 11-21): Mohamed is a client now, so his Upwork thread lives in ROOSTS > Clients, never in the hunt feed.
// API origin: same-origin behind app.eagleeye.sh (the tunnel routes /api/* to eagle-server); the tailnet API on ra.*.ts.net
const EE_API = ["8450", "8460"].includes(location.port) ? location.protocol + "//" + location.hostname + ":8451" : "";   // the dev UI on :8450 talks to its API on :8451; everywhere else same-origin
// TENANT (fleet#6125): the one UI at / is filtered by who is signed in (Cloudflare Access -> the server picks their tenant). A person with
// several tenants (Tyler) switches with ?tenant=<slug>, remembered per browser; every data call below carries it as ?workspace=.
const EE_TENANT = (() => { try { const q = new URLSearchParams(location.search).get("tenant"); if (q) localStorage.setItem("ee-tenant", q); return q || localStorage.getItem("ee-tenant") || ""; } catch (e) { return new URLSearchParams(location.search).get("tenant") || ""; } })();
// Paths ui/server.py itself answers (the Python side of :8450): same-origin, never the TS API on :8451, which 404s them (12-03).
const EE_UI_OWNED = /^\/api\/(money|jobhunt|systems|kit|calls|active|slo|record\/queue|live_submission)(\/|\?|$)/;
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
  // EVERY time Eagle Eye shows is Eastern (Tyler 11-30: "every time in ET, no UTC anywhere"), whatever zone the viewer's device is in.
  // Feeds carry UTC (ISO, Z); fmt() renders it in America/New_York and the label is always "ET".
  const TZ = "America/New_York";
  const fmt = (ts, o) => { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString("en-US", Object.assign({timeZone: TZ}, o)); };
  const zone = () => "ET";
  const SHORT_DT = {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"};
  const day = ts => ts ? fmt(ts, {month: "short", day: "numeric"}) : "–";
  const exact = ts => ts ? fmt(ts, SHORT_DT) + " ET" : "–";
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

  const TYPE = {job: "Job post", upwork: "Upwork", egypt_jobs: "Egypt jobs"};
  // THE FIVE HUNT TYPES (Tyler 12-03): the label every badge and chip shows; a row's `type` stays its look (upwork | job), its `huntType` is the type. Egypt is a market tag, never a type.
  const HUNT_L = {upwork: "Upwork", founder: "Founder", cold_apps: "Cold apps", sprint: "Sprint", investor: "Investor"};
  // what is BUILT in the one-shot's package (API one_shot_system.state), in plain words + the tap/hover explanation
  const DEMO = {
    "MVP live": {say: "working app live", ok: true, about: "A working app built for this job is published; open it from the hunt page."},
    "Working demo": {say: "working version", ok: true, about: "A working version runs on sample data (a recorded terminal run), plus the architecture diagram."},
    "Diagram only": {say: "diagram only", ok: null, about: "Only the architecture diagram is built; no working app yet."},
    "Script only": {say: "script only", ok: null, about: "Only the walkthrough script is written; nothing on screen is built yet."},
    "Not built": {say: "not built", ok: false, about: "The one-shot is chosen but nothing is built yet."},
  };
  // a hunt whose VSL went out never needed a demo: "Not built" is wrong there
  // 11-30: a one-shot whose video is built (a ready / built / rendered step on its timeline, or ready/sent state) is never "Demo: not built": the package folder
  // has no demo app, but the one-shot itself exists
  const builtStep = r => (r.tl?.steps || []).some(s => ["built", "recorded"].includes(s.key) && (s.state === "done" || s.state === "done_no_time"));
  const demoOf = r => (r.oss.state === "Not built" && (r.vsl === "sent" || r.tl?.vsl?.sent_at))
    ? {say: "none needed, VSL sent", ok: true, about: "This hunt went out as a VSL; no demo app was part of it."}
    : r.oss.state === "Not built" && (builtStep(r) || ["recorded", "sent"].includes(r.st?.key))
    ? {say: "video built, no demo app", ok: true, about: "The one-shot video is built and ready; no demo app was part of it."} : DEMO[r.oss.state] || DEMO["Not built"];
  const VSL = ["record", "recorded", "sent"];
  const VSL_L = {record: "Record", recorded: "Recorded", sent: "Sent"};

  // THE ONE TIMELINE of a hunt (Tyler 11-30): the server derives Posted, Built, Recorded, Sent from one state (api-v2.md); the row and the page both draw exactly these.
  const steps = r => r.timeline || [];
  // One /api/v2 hunt row -> the row the list and the page draw. Nothing is derived here: the title, state, timeline, activity and facts come from the API.
  function fromV2(h) {
    const type = h.kind === "upwork" ? "upwork" : "job", huntType = h.kind;
    const r = {
      id: h.id, item: h.id, type, huntType, market: h.market || null, kind: null, lane: type === "upwork" ? "upwork" : "jobs", target: h.title, title: h.title, client: h.client, signal: h.client || "",
      ts: h.posted_at, found: h.found_at, subs: [...new Set(h.tags || [])], location: h.location, roleClass: h.employment, logo: h.logo, url: h.url, nums: h.facts || [],
      oneshot: h.demo, vsl: h.vsl_stage, status: h.status, replyCount: h.reply_count, source: h.source, closed: !!h.closed, oss: h.one_shot, job_tag: h.job_tag, jobid: h.job_id,
      tracker: h.tracker, st: h.state, claim: h.claim || null, timeline: h.timeline, activity: h.activity, raw: h.lag, fit: null, founder: h.founder || null,
      oneshotJob: h.oneshot || null, warm: h.warm || null, ident: h.ident || null, review: h.review || null, outcome: h.outcome || null,
      tl: {primary: h.posted_at ? {kind: "Posted", at: h.posted_at} : {kind: "Found", at: h.found_at}, found_at: h.found_at, steps: h.timeline, vsl: h.video, letter: h.letter, run: h.build, stuck: h.stuck},
      contact: {name: h.client, ch: type === "upwork" ? ["upwork"] : [], job: h.job_id}, sends: [], repl: [], log: [],
    };
    // the one-shot system names the demo pill (Demo: working version / not built ...); the row's own talk script survives it (T-005173)
    if (r.oss) {
      if (r.oneshot?.file && r.oneshot.ok === true && r.type !== "upwork") r.script = String(r.oneshot.file);
      const d = demoOf(r);
      r.oneshot = r.oss.key ? {kind: d.ok ? "demo" : "video", label: "Demo: " + d.say, about: d.about, ok: d.ok, url: r.oss.url, file: r.oss.package} : null;
    }
    if (h.demo_url) {   // Architect 12-05 (31275): the built demo page (demos.tyleryouk.com/<tag>/) is clickable on the row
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
  const build = d => ({rows: (d.items || []).map(fromV2), roosts: [], built: d.built || null, page: {total: d.total, more: !!d.next_cursor, cursor: d.next_cursor, ms: d.ms}});

  let DATA = null;
  // ROOSTS = replied/booked people from /api/roosts (opt/roosts.js), sorted by due soonest; never the feed's roster rows
  async function roostsInto(D) {
    if (!window.EERoosts) { D.roosts = D.roosts || LASTROOSTS?.rows || []; return; }
    // Opening #roosts directly used to show an empty list when the first read failed (a slow ledger, a cold server): it is read again
    // twice before it gives up, a failed read keeps the last good rows, and a read that lands late repaints the list (UTO-6263).
    for (const wait of [0, 700, 2000]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      try { const r = await window.EERoosts.load(); LASTROOSTS = r; D.roosts = r.rows; D.pipelines = r.pipelines; D.roostsBuilt = r.built; return; } catch (e) { /* try again */ }
    }
    D.roosts = LASTROOSTS?.rows || []; D.pipelines = D.pipelines || LASTROOSTS?.pipelines || [];
    if (!LASTROOSTS) setTimeout(async () => { try { const r = await window.EERoosts.load(); LASTROOSTS = r; D.roosts = r.rows; D.pipelines = r.pipelines; D.roostsBuilt = r.built;
      document.dispatchEvent(new Event("ee:roosts-late")); } catch (e) { /* the next refresh reads it */ } }, 8000);
  }
  let LASTROOSTS = null;
  // VIDEOS = the tenant's videos from /api/videos: a hunt row shows the one linked to it, the rest list under Clips; null = not readable
  async function videosInto(D) {
    try { const r = await fetch(EE_URL("/api/videos", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
      D.videos = r.rows || []; } catch (e) { D.videos = null; }
  }
  // PLANS = the living plans + the Tyler records queue from /api/clients (opt/plans.js, T-005038); null = not readable
  async function plansInto(D) {
    if (!window.EEPlans) return;
    try { D.plans = await window.EEPlans.load(); } catch (e) { D.plans = null; }
  }
  // JOB HUNT = the one job-hunt pipeline table from /api/jobhunt (opt/jobhunt.js, UTO-6316); null = not readable
  async function jobhuntInto(D) {
    if (!window.EEJobHunt) return;
    try { D.jobhunt = await window.EEJobHunt.load(); } catch (e) { D.jobhunt = null; }
  }
  // MONEY = the opening view (Tyler cards 12-03): cash landed + outcome tiles; null parts = not readable
  async function moneyInto(D) {
    if (!window.EEMoney) return;
    try { D.money = await window.EEMoney.load(); } catch (e) { D.money = null; }
  }
  let REPAINT = null;
  // PAGING (Tyler 11-30): the server returns 10 hunts per call (/api/feed?page=&size=) with the filters and the search applied; one call opens the page,
  // the next page is read when the user scrolls to the bottom. PAGE = where the list is; a `seq` drops an answer that a newer filter has outdated.
  const PAGE = {cursor: null, size: 30, total: null, more: false, loading: false, seq: 0, ms: null};
  const feedQS = cursor => ["limit=" + PAGE.size, cursor && "cursor=" + encodeURIComponent(cursor), F.kind && F.kind !== "deals" && F.kind !== "playbooks" && "kind=" + F.kind, F.market && "market=" + F.market, F.state && F.state !== "active" && "state=" + F.state, F.posted && "posted=" + F.posted, HV.view === "warm" && "warm=1",
    F.posted === "today" && "since=" + encodeURIComponent(startOfToday().toISOString()), Q.q && "q=" + encodeURIComponent(Q.q)].filter(Boolean).join("&");
  // /review/ (Tyler 12-01 "Build it"): the same list, the same row, holding only the Ready hunts. The queue names them (it is ordered Ready first, oldest first); each is read as a hunt row.
  const REVIEW = /^\/review\b/.test(location.pathname);
  if (REVIEW) { document.documentElement.classList.add("review"); const o = new URLSearchParams(location.search).get("open"); if (o && !location.hash) history.replaceState(null, "", location.pathname + "#hunts/" + encodeURIComponent(o)); }
  async function readyHunts() {
    const q = await fetch(EE_URL("/api/v2/queue", "_=" + Date.now()), {cache: "no-store"}).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    const rows = await Promise.all((q.items || []).filter(i => i.status === "ready").map(i => fetch(EE_URL("/api/v2/hunts/" + encodeURIComponent(i.id))).then(r => r.ok ? r.json() : null).catch(() => null)));
    const items = rows.filter(Boolean); return {items, total: items.length, next_cursor: null};
  }
  // ACTIVE (Tyler 12-04): the jobs Tyler and Eagle are working right now. The list is /api/active ({tags: [job_tag, ...]}, the server's active.json); each tag is read as a hunt row
  // (q=<tag>), newest ready first, so the view never depends on which page of 800+ hunts the job sits on.
  async function activeHunts(qs) {
    const a = await fetch(EE_URL("/api/active", "_=" + Date.now()), {cache: "no-store"}).then(r => r.ok ? r.json() : {tags: []}).catch(() => ({tags: []}));
    const got = await Promise.all((a.tags || []).map(t => fetch(EE_URL("/api/v2/hunts", "limit=5&q=" + encodeURIComponent(t))).then(r => r.ok ? r.json() : null).then(d => (d?.items || []).find(i => String(i.job_tag) === String(t))).catch(() => null)));
    const items = got.filter(Boolean).sort((x, y) => String(y.state?.ready_at || "").localeCompare(String(x.state?.ready_at || "")));
    // nothing is active (no active.json yet, or the server has no /api/active): the view shows this week's hunts, never an empty page (the nightly UI crawl, fleet#2097)
    if (!items.length) return fetch(EE_URL("/api/v2/hunts", qs + (/(^|&)posted=/.test(qs) ? "" : "&posted=week")), {cache: "no-store"}).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    return {items, total: items.length, next_cursor: null};
  }
  // STRONG FIT (UTO-7813): the hunts in the /record ranking (record_queue.py, top 10, deny list applied). STRONG holds their job tags; the view reads each as a hunt row like Active does.
  const STRONG = new Set();
  const strongTags = () => fetch(EE_URL("/api/record/queue", "_=" + Date.now()), {cache: "no-store"}).then(r => r.ok ? r.json() : {items: []}).catch(() => ({items: []}))
    .then(d => { const t = (d.items || []).filter(i => i.lane === "upwork" && i.tag).map(i => String(i.tag)); STRONG.clear(); t.forEach(x => STRONG.add(x)); return t; });
  async function strongHunts() {
    const tags = await strongTags();
    const got = await Promise.all(tags.map(t => fetch(EE_URL("/api/v2/hunts", "limit=5&q=" + encodeURIComponent(t))).then(r => r.ok ? r.json() : null).then(d => (d?.items || []).find(i => String(i.job_tag) === String(t))).catch(() => null)));
    const items = tags.map((t, k) => got[k]).filter(Boolean);   // the ranking's own order
    return {items, total: items.length, next_cursor: null};
  }
  const plainHunts = (qs, bust) => (HV.view === "active" || F.state === "active") && !Q.q ? activeHunts(qs) : fetch(EE_URL("/api/v2/hunts", qs + (bust ? "&_=" + Date.now() : "")), bust ? {cache: "no-store"} : undefined).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  const fetchHunts = (qs, bust) => REVIEW ? readyHunts() : HV.view === "strong" && !Q.q ? strongHunts() : Promise.all([plainHunts(qs, bust), strongTags()]).then(([d]) => d);   // every view reads the ranking so its rows carry the chip
  const pageInfo = d => { PAGE.total = d.total ?? null; PAGE.more = !!d.next_cursor; PAGE.cursor = d.next_cursor || null; PAGE.ms = d.ms ?? null; };
  async function load() {
    const seq = ++PAGE.seq, t0 = performance.now();
    const d = await fetchHunts(feedQS(null));
    PAGE.first_ms = Math.round(performance.now() - t0);
    const prev = DATA; DATA = build(d); pageInfo(d);
    if (prev) { DATA.roosts = prev.roosts; DATA.pipelines = prev.pipelines; DATA.videos = prev.videos; DATA.plans = prev.plans; DATA.jobhunt = prev.jobhunt; DATA.money = prev.money; }
    window.__eePage = PAGE;
    return DATA;
  }
  // the rest of the page's data (roosts, videos, clients): read after the first rows are on screen, never in front of them
  const extras = () => Promise.all([window.EECalls ? window.EECalls.load() : null, roostsInto(DATA), videosInto(DATA), plansInto(DATA), jobhuntInto(DATA), moneyInto(DATA)]).then(r => { if (window.paintPursuit) window.paintPursuit(); return r; });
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
    return `<div class="brand"><img id="mark" src="/eye.png" alt="Eagle Eye"><div class="word"><b>EAGLE EYE</b><span>the networking machine</span></div></div>`;
  }
  function intro() {
    const root = document.documentElement;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || /nointro/.test(location.search)) { root.classList.add("intro-done"); return Promise.resolve(); }
    root.classList.add("intro-on");
    return new Promise(res => setTimeout(() => {
      const dock = () => { root.classList.remove("intro-on"); root.classList.add("intro-done"); res(); };
      if (document.startViewTransition) document.startViewTransition(dock); else dock();
    }, 430));
  }

  async function ask(lane, q) {
    try {
      const r = await fetch("/api/ask", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({q, lane, person: EE_TENANT || undefined})});
      const j = await r.json();
      return j.answer ? j.answer.replace(/\*\*/g, "") : "–";
    } catch (e) { return "–"; }
  }

  // FILTERS (Tyler 11-30): kind, state and posted are applied by the SERVER (/api/feed?kind=&state=&posted=&q=); only a tenant's whole-list feed is filtered here.
  const F = {kind: null, market: null, state: null, posted: null};
  // ?kind=<chip> opens Hunts on that kind chip (UTO-6611: the app's eagleeye://hunts?kind=playbooks keeps its query)
  { const k = new URLSearchParams(location.search).get("kind"); if (k && /^[a-z_]{2,20}(,[a-z_]{2,20}){0,4}$/.test(k)) F.kind = k; }
  const KINDS = [["upwork", "Upwork"], ["founder", "Founder"], ["cold_apps", "Cold apps"], ["sprint", "Sprint"], ["investor", "Investor"], ["all", "All"]];   // the five hunt types + all
  const MARKETS = [["egypt", "Egypt"]];   // a market is a tag on a founder or cold_apps row, a filter beside the types (never a type)
  const STATES = [["active", "Active"], ["posted", "Posted"], ["building", "Building"], ["recorded", "Recorded"], ["sent", "Sent"]];   // Tyler 12-01: the timeline's four, no "send failed"
  const POSTED = [["week", "This week"], ["all", "All time"], ["hour", "Last hour"], ["today", "Today"]];   // This week is the default (F.posted null); All time pages through every hunt
  const KIND_OF = {upwork: "upwork", founder: "founder", cold_apps: "cold_apps", sprint: "sprint", investor: "investor"};
  const KIND_L = HUNT_L;
  // UTO-19229 (Tyler 12-14: "if there's any way I can click 2 different kinds ... startup and cold apps"): the five hunt types are multi-select.
  // F.kind holds one key or a comma list in chip order ("founder,cold_apps"); a tap on a hunt type adds or removes it. All, Deals and Playbooks stay single.
  const HUNT_KINDS = Object.keys(KIND_OF);
  const kindSet = () => F.kind ? F.kind.split(",") : [];
  const kindOn = v => kindSet().includes(v);
  const kindToggle = v => { const s = kindSet();
    if (!HUNT_KINDS.includes(v) || !s.every(k => HUNT_KINDS.includes(k))) return F.kind === v ? null : v;
    const n = s.includes(v) ? s.filter(k => k !== v) : s.concat(v); return HUNT_KINDS.filter(k => n.includes(k)).join(",") || null; };
  // ?q=4198 opens a lookup from a URL. q finds a hunt by the last digits of its Upwork job id, its slug (up-...-4198) or words of its title/company, across ALL rows.
  const QS = new URLSearchParams(location.search);
  // HUNTS saved views (Tyler 12-03): Needs me (default) = a VSL built or building, not sent; Waiting on reply = sent, no reply yet; Sent and Posted this week are server filters (F.state / F.posted)
  const HV = {view: "active", ok: r => HV.view === "active" || HV.view === "strong" || HV.view === "warm" || F.state === "active" ? true : HV.view === "needs" ? ["recorded", "building"].includes(r.st?.key) : HV.view === "waiting" ? r.st?.key === "sent" && !(r.replyCount > 0) : true,
    set(v) { HV.view = v; F.state = v === "sent" ? "sent" : v === "active" ? "active" : null; F.posted = v === "week" ? "week" : null; }};
  // ROOSTS chips: All / Clients / Owners / Close friends. Prospects are open deals: they live in Hunts, never here (Tyler 12-01 cards, 12-03).
  const RGROUP = {client: "client", owner: "owner", friend: "close_friend", close_friend: "close_friend"};
  const RV = {chip: "all", ok: x => x.roost?.view === "roosts" && (RV.chip === "all" || RGROUP[x.roost?.type] === RV.chip)};
  const prospectRows = rows => (rows || []).filter(x => x.roost?.view === "hunts");   // a person with an open deal: a Hunts row
  const Q = {q: (QS.get("q") || "").trim()};
  const slugOf = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const hay = r => { const id = String(r.jobid || r.raw?.job || r.contact?.job || (String(r.url || "").match(/~0\d{10,}/) || [""])[0] || "").replace(/\D/g, "");
    return {id, text: [r.target, r.signal, r.title, r.job_tag, r.contact?.name, r.url, r.item, slugOf(r.title || r.signal) + "-" + (r.job_tag || id.slice(-4))].join(" ").toLowerCase()}; };
  const qMatch = r => { const h = hay(r), q = Q.q.toLowerCase(); if (!q) return true;
    const tail = (q.match(/-(\d{3,})$/) || [])[1];                                   // a slug "up-...-4198": its job-id digits
    if (tail && h.id.endsWith(tail)) return true;
    return q.split(/\s+/).every(t => /^\d+$/.test(t) ? (h.id.endsWith(t) || String(r.job_tag || "").endsWith(t)) : h.text.includes(t)); };
  const startOfToday = etStartOfToday;
  const postedSince = () => F.posted === "hour" ? Date.now() - 36e5 : F.posted === "week" ? Date.now() - 7 * 864e5 : F.posted === "today" ? startOfToday().getTime() : null;
  const filtered = () => !!(F.kind || F.market || F.state || (F.posted && F.posted !== "week"));
  // the whole-list fallback (a tenant feed with no page block): the same filters in the page
  const kindOk = r => (F.kind === "all" || !F.kind || kindOn(r.huntType)) && (!F.market || r.market === F.market);
  const match = r => kindOk(r) && (!F.state || F.state === "active" || (r.st?.key === F.state)) && (postedSince() == null || Date.parse(r.ts) >= postedSince()) && qMatch(r);
  const facets = kindOk;
  const STATUS = [];

  // full-page open: the row's box grows to the page (Motion), Esc / back reverses
  function openFrom(rowEl, page) {
    const M = window.Motion;
    const r = rowEl ? rowEl.getBoundingClientRect() : {top: innerHeight / 2, bottom: innerHeight / 2};
    page.hidden = false;
    page.scrollTop = 0;
    document.documentElement.classList.add("ee-open");          // lock the list behind; keys + wheel go to the page
    page.tabIndex = -1; page.focus({preventScroll: true});
    const from = `inset(${Math.max(0, r.top)}px 0px ${Math.max(0, innerHeight - r.bottom)}px 0px)`;
    if (!M || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    M.animate(page, {clipPath: [from, "inset(0px 0px 0px 0px)"]}, {duration: .42, easing: [.65, 0, .2, 1]});
    M.animate(page.querySelectorAll("[data-in]"), {opacity: [0, 1], y: [10, 0]}, {delay: M.stagger(.035, {startDelay: .18}), duration: .3});
  }
  function close(page, rowEl) {
    const M = window.Motion;
    document.documentElement.classList.remove("ee-open");
    if (document.activeElement === page) page.blur();
    if (!M || !rowEl || matchMedia("(prefers-reduced-motion: reduce)").matches) { page.hidden = true; return; }
    const r = rowEl.getBoundingClientRect();
    M.animate(page, {clipPath: ["inset(0px 0px 0px 0px)", `inset(${r.top}px 0px ${innerHeight - r.bottom}px 0px)`]}, {duration: .32, easing: [.65, 0, .2, 1]})
      .then(() => { page.hidden = true; page.style.clipPath = ""; });
  }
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
    let view = location.hash.includes("roosts") ? "roosts" : /#hunts/.test(location.hash) ? "hunts" : "money", rowEl = null;
    const huntRows = () => DATA.rows.filter(HV.ok);   // the server filtered the page by kind / Sent / week; Needs me and Waiting on reply are cut here
    const roostRows = () => DATA.roosts.filter(RV.ok);
    const rowsFor = () => view === "hunts" ? huntRows() : view === "money" ? [] : roostRows();
    const LINKED = [];   // hunts opened by a deep link that the list's page does not hold (older than 7 days, unfit, or past page 1)
    const find = id => DATA.rows.concat(DATA.roosts, LINKED).find(r => r.id === id);
    // DEEP LINK (fleet#2097): ?hunt=<slug | job number | hunt id> or #hunts/<hunt id> opens that hunt's own page, found by the server, whatever the list shows
    async function linkHunt(key) {
      if (!key || /^R-/.test(key) || find(key)) return find(key) ? key : null;
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
      try {
        const d = await fetch(EE_URL(uuid ? "/api/v2/hunts/" + key : "/api/v2/hunts", uuid ? "" : "limit=5&q=" + encodeURIComponent(key))).then(r => r.ok ? r.json() : null);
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
      const all = rowsFor(), win = view === "hunts" && !!o.rowHTML && all.length > 0;
      o.list.innerHTML = o.renderList(view, win ? all.slice(0, FIRST) : all, all);
      W.on = false; o.list.style.overflowAnchor = "";
      const els = win ? [...o.list.children].filter(e => e.dataset.row) : [];   // the list's own rows (the Deals block below holds roost rows of its own)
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
      if (view !== "hunts") return;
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
      if (!n) { n = document.createElement("div"); n.setAttribute("data-load-error", ""); n.className = "meta"; n.style.cssText = "color:var(--uto-color-error);padding:8px 16px"; o.list.parentNode.insertBefore(n, o.list); }
      n.textContent = m; };
    const why = e => String((e && e.message) || e).slice(0, 80);
    async function reload(keepBar) {
      const seq = PAGE.seq + 1;
      try { await load(); note(null); } catch (e) { note("Could not load this filter or search (" + why(e) + "): the list below is the previous one, not this filter."); return; }
      if (seq !== PAGE.seq) return;
      paint(false, keepBar); if (o.onTotal) o.onTotal(); extras().then(() => { if (view === "hunts") { if (window.paintVideos) window.paintVideos(); } else paint(false); }).catch(() => {});
    }
    REPAINT = () => { if (view === "money" && o.page.hidden) paint(false); };
    function open(id, el) {
      const r = find(id); if (!r) return;
      rowEl = el || o.list.querySelector(`[data-row="${id}"]`);
      const list = view === "hunts" ? huntRows() : roostRows();
      o.page.innerHTML = o.renderDetail(r, {view, idx: list.findIndex(x => x.id === id) + 1, n: list.length, prev: list[list.findIndex(x => x.id === id) - 1]?.id, next: list[list.findIndex(x => x.id === id) + 1]?.id});
      openFrom(rowEl, o.page);
      history.replaceState(null, "", "#" + view + "/" + id);
    }
    function shut() { if (o.page.hidden) return; close(o.page, rowEl && rowEl.isConnected ? rowEl : o.list.querySelector(`[data-row="${(location.hash.split("/")[1] || "")}"]`)); history.replaceState(null, "", "#" + view); }
    document.addEventListener("click", e => {
      const t = e.target.closest("[data-tab]");
      if (t && REVIEW) { location.href = "/#" + t.dataset.tab; return; }
      if (t) { view = t.dataset.tab; close(o.page, null); history.replaceState(null, "", "#" + view); paint(true); if (view !== "hunts") extras().then(() => paint(false)).catch(() => {}); return; }
      const pop = e.target.closest("[data-pop]");
      const inPop = !pop && e.target.closest("[data-popbody]");   // a tap inside an open menu keeps it open (a filter choice re-renders it, still open)
      if (!inPop) document.querySelectorAll("[data-popbody]").forEach(b => { if (!pop || b.dataset.popbody !== pop.dataset.pop) b.hidden = true; });
      if (pop) { const b = document.querySelector(`[data-popbody="${pop.dataset.pop}"]`); if (b) b.hidden = !b.hidden; return; }
      const f = e.target.closest("[data-f]");
      if (f) { const k = f.dataset.f, v = f.dataset.v || null; F[k] = k === "kind" && v ? kindToggle(v) : F[k] === v ? null : v;
        const was = !!document.querySelector("[data-popbody]:not([hidden])"); o.bar.innerHTML = o.renderBar(view);
        document.querySelectorAll("[data-popbody]").forEach(b => { b.hidden = !was; }); reload(true); return; }
      const go = e.target.closest("[data-go]");
      if (go) { open(go.dataset.go); return; }
      const c = e.target.closest("[data-close]");
      if (c) { shut(); return; }
      const r = e.target.closest("[data-row]");
      if (r && !e.target.closest("a,button,video,input,select,summary")) open(r.dataset.row, r);
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape") shut(); });
    document.addEventListener("ee:roosts-late", () => { if (view === "roosts" && o.page.hidden) paint(false); });
    // a hash typed or linked (#plans, #roosts, #hunts, #hunts/<id>) goes where it says, whatever is open (the hunt page used to stay up over the other tabs)
    addEventListener("hashchange", () => {
      const m = location.hash.match(/^#(money|hunts|roosts)(?:\/([\w-]+))?/); if (!m || !DATA) return;
      if (m[1] !== view) { view = m[1]; close(o.page, null); paint(true); if (view !== "hunts") extras().then(() => paint(false)).catch(() => {}); }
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
      try { await load(); } catch (e) { note("Could not load the hunts (" + why(e) + "): reload the page to try again."); return; }
      paint(true); if (o.onTotal) o.onTotal();
      if (view !== "hunts") await extras();
      if (view !== "hunts") paint(false); else extras().then(() => { if (window.paintVideos) window.paintVideos(); }).catch(() => {});
      const hk = new URLSearchParams(location.search).get("hunt");
      if (hk) { const id = await linkHunt(hk.trim()); if (id) history.replaceState(null, "", location.pathname + location.search.replace(/[?&]hunt=[^&]*/, "").replace(/^&/, "?") + "#hunts/" + id); }
      const m = location.hash.match(/#(?:hunts|roosts)\/([\w-]+)/);
      if (m) {
        // For roosts links, wait for roosts data to load
        if (m[1] === "roosts") {
          await new Promise(resolve => {
            const check = setInterval(() => {
              if (DATA && DATA.roosts && DATA.roosts.length > 0) {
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
      // a link to a Hunts person (R-<roost id>) waits for the roosts, which load after the first paint on the Hunts tab (fleet#9128)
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
    // LIVE, NO POLLING (11-22; Tyler: live updates, no polling, no manual refresh). The server pushes every write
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
        await roostsInto(next); await videosInto(next); await plansInto(next); await jobhuntInto(next);
        if (view === "money") { await moneyInto(next); const mOld = JSON.stringify([DATA.money, DATA.roosts, DATA.jobhunt]); DATA.money = next.money; DATA.roosts = next.roosts; DATA.jobhunt = next.jobhunt; DATA.plans = next.plans; if (o.page.hidden && mOld !== JSON.stringify([next.money, next.roosts, next.jobhunt])) paint(false); return; }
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
        const onlyTop = fresh.length > 0 && DATA.rows.slice(0, fresh.length).every(r => !old.has(r.id)) && !reordered; DATA.roosts = next.roosts; DATA.pipelines = next.pipelines; if (window.paintPursuit) window.paintPursuit(); DATA.videos = next.videos; DATA.plans = next.plans; DATA.built = next.built;
        PAGE.total = d.total ?? PAGE.total;
        if (o.page && !o.page.hidden) return;
        if (view === "roosts") { paint(false); return; }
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
      const NOUNS = ["video", "item", "company", "person", "roost", "touch", "reply", "recording", "one_shot", "one_shot_system", "next_step", "hunt_type", "viewer", "event"];
      const VERBS = ["created", "updated", "deleted", "restored"];
      const EXTRA = ["item.found", "item.qualified", "item.merged", "fact.applied", "touch.queued", "touch.sent", "touch.opened", "touch.watched",
                     "touch.cancelled", "reply.received", "recording.final", "one_shot.ready", "resync"];
      for (const t of new Set([...NOUNS.flatMap(n => VERBS.map(v => n + "." + v)), ...EXTRA])) es.addEventListener(t, kick);
    }
    return {open, shut, paint, reload, search, more};
  }

  return {REVIEW, steps, DEMO, demoOf, app, ICON, TYPE_ALL, $, esc, ago, day, exact, zone, fmt, SHORT_DT, TZ, icon, TYPE, VSL, VSL_L, STATUS, F, kindOn, kindToggle, HV, STRONG, RV, prospectRows, Q, KINDS, MARKETS, HUNT_L, STATES, POSTED, KIND_L, KIND_OF, PAGE, facets, match, filtered, load, brand, intro, ask, openFrom, close, streamIn, get data() { return DATA; }};
})();
