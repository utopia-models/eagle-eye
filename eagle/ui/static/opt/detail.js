// Eagle Eye hunt DETAIL page (full page, Linear issue-view structure: main column + properties rail). Black/gold.
// Contract: the feed page calls window.EEDetail.render(row, {nav: {view, idx, n, prev, next}, EE}) and inserts the HTML.
// Rule (Tyler 11-21): no Ask bar, zero sentences. Components carry the data. A card renders only when it has real data.
//
// PKG = the real package files a hunt row points at, read on Ra 2026-11-21 (the snapshot has no per-hunt package data):
//   ai-automation: net/work/vsl/ai-automation/{vsl-90s-context.md, stage.json, demo.md,
//     architecture.yaml, tyler-script.md (v15), runsheet.md, ai-automation-architecture.png}; Upwork ledger
//     /home/upwork/.claude/state/net/upwork/ledger.jsonl (job_read, demo_ready, vsl_pick, job_private); takes
//     /srv/vsl/2026-11-18/ai-automation-take*.{json,md,mp4} + frames; git log of the package folder; demo host probe 530 at 22:11Z.
//   ai-data: /srv/eagle-eye/data/studio.json (takes, scores, tasks); net/work/vsl/ai-data/{stage.json, vsl-90s-context.md, ai-data-vsl.png}.
(() => {
  const PKG = {};   // no per-hunt fixtures in the UI (they held one tenant's Upwork packages): packages come from the API (loadHunt)

  let X = null; // shared.js helpers (EE is a global lexical const, not a window property): ctx.EE first
  const E = () => X || (X = (typeof EE !== "undefined" ? EE : window.EE));
  const esc = s => E().esc(s);
  const icon = (n, c) => E().icon(n, c);
  const ago = ts => E().ago(ts);
  const exact = ts => E().exact(ts);
  const mmss = s => s == null ? "–" : Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");
  const host = u => { try { return new URL(u).host.replace(/^www\./, ""); } catch (e) { return u; } };
  const TYPE = {application: "Application", job: "Job post", egypt_jobs: "Egypt jobs", upwork: "Upwork", client: "Client", network: "Network"};
  const ICON = {application: "send", job: "job", egypt_jobs: "job", upwork: "upwork", client: "client", network: "net", warm_prospect: "client", friend: "net", close_friend: "net", owner: "client"};
  const STAGES = [["record", "Record"], ["recorded", "Recorded"], ["sent", "Sent"]];
  // agent avatars: shades of the one palette (/opt/tokens.css), never a new hue
  const AG = {upwork: "var(--uto-color-accent)", eagle: "var(--uto-color-accent)"};

  const slugOf = r => {
    const m = String(r.source || "").match(/net\/work\/vsl\/([\w-]+)\//);
    if (m) return m[1];
    const j = r.contact?.job; if (j) for (const k in PKG) if (PKG[k].job === j) return k;
    const t = String(r.target || "").toLowerCase().trim().replace(/\s+/g, "-");
    return PKG[t] ? t : null;
  };

  // ---- atoms ----
  const badge = (t, r) => `<span class="ed-tb ${t}">${icon(ICON[t] || "job")}${esc((r && EE.HUNT_L[r.huntType]) || TYPE[t] || t)}</span>`;
  const sub = (s, cls = "") => `<span class="ed-sub ${cls}">${s}</span>`;
  const stc = s => "st s-" + String(s).toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  const num = (k, v) => `<span class="ed-num"><b>${esc(v)}</b>${esc(k)}</span>`;
  const av = (who, big) => `<span class="ed-av ${big ? "lg" : ""}" style="--c:${AG[who] || "var(--uto-color-accent)"}" title="${esc(who)}">${esc(String(who || "·")[0].toUpperCase())}</span>`;
  const agent = (who, role) => who ? `<span class="ed-agent">${av(who)}<span>${esc(who)}</span>${role ? `<em>${esc(role)}</em>` : ""}</span>` : "";
  const time = ts => ts ? `<time class="ed-time" title="${esc(exact(ts))}">${esc(ago(ts))}</time>` : "";
  const mark = r => r.logo ? `<img class="ed-logo" src="${esc(r.logo)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ed-mono',textContent:'${esc(String(r.target || "·")[0])}'}))">`
    : `<span class="ed-mono">${badge(r.type, r).includes("upwork") ? icon("upwork") : esc(String(r.target || "·")[0])}</span>`;
  const card = (key, ic, title, count, body, extra = "") => `<section data-in class="ed-card" data-card="${key}">
      <header><span class="ed-ch">${icon(ic)}${esc(title)}</span>${count != null ? `<span class="ed-count">${esc(count)}</span>` : ""}<span class="ed-sp"></span>${extra}</header>
      <div class="ed-body">${body}</div></section>`;
  const prop = (k, v) => v ? `<div class="ed-prop"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>` : "";
  const ext = (u, label) => u ? `<a class="ed-link" href="${esc(u)}" target="_blank" rel="noopener">${icon("link")}${esc(label || host(u))}</a>` : "";
  const chOf = c => /upwork/i.test(c) ? "upwork" : /mail|letter/i.test(c) ? "mail" : /linkedin/i.test(c) ? "user" : /call|phone/i.test(c) ? "reply" : "send";

  function stageBar(v) {
    const at = STAGES.findIndex(s => s[0] === v);
    return `<div class="ed-stage" title="VSL stage">${STAGES.map(([k, l], i) => `<span class="st ${i < at ? "done" : i === at ? "now" : ""}">
      <i>${i < at ? icon("check") : ""}</i>${l}</span>${i < STAGES.length - 1 ? `<span class="bar ${i < at ? "done" : ""}"></span>` : ""}`).join("")}</div>`;
  }

  // ---- hunt package, served static at /hunts/<slug>/{script.md, tabs.txt, evidence/} ----
  const HA = {};
  const huntSlug = r => { const m = String(r.oneshot?.label || "").match(/talk-script\s+([\w-]+)/i); if (m) return m[1]; 
    // Upwork rows: the built VSL lives at /hunts/<package>/take.mp4 (r.oss.package)
    const pk = r.type === "upwork" && String(r.oss?.package || "").split("/").filter(Boolean).pop(); return pk && /^[\w-]+$/.test(pk) ? pk : null; };
  const txt = u => fetch(u, {cache: "no-store"}).then(x => x.ok ? x.text() : "").catch(() => "");
  function loadHunt(slug) {
    if (HA[slug]) return HA[slug].p;
    const base = "/hunts/" + encodeURIComponent(slug) + "/";
    // read the folder listing first and request only files it lists: a take not recorded yet is never a 404 in the console
    const p = txt(base).then(ls => { const has = f => ls.includes(`href="${f}"`);
      return Promise.all([has("script.md") ? txt(base + "script.md") : "", has("tabs.txt") ? txt(base + "tabs.txt") : "", has("evidence/") ? txt(base + "evidence/") : "",
        has("take.mp4") ? fetch(base + "take.mp4", {method: "HEAD", cache: "no-store"}).then(x => x.ok ? x.headers.get("Last-Modified") || "yes" : "").catch(() => "") : ""]); }).then(([md, tabs, idx, take]) => {
      const takes = [];
      md.replace(/<!--[\s\S]*?-->/g, "").split("\n").forEach(l => {
        l = l.trim(); if (!l || /^# /.test(l)) return;
        const h = l.match(/^##\s*(\d+)\s*[·.\-:]?\s*(.*?)\s*(?:\((\d+)\s*s\))?$/);
        if (h) takes.push({n: +h[1], name: h[2], secs: h[3] ? +h[3] : null, lines: []});
        else if (takes.length && !/^#/.test(l)) takes[takes.length - 1].lines.push(l.replace(/^[-*]\s+/, ""));
      });
      const ev = [...idx.matchAll(/href="([^"?#\/]+\.(?:png|jpe?g|webp))"/gi)].map(m => base + "evidence/" + m[1]);
      return HA[slug].d = {takes, tabs: tabs.split("\n").map(x => x.trim()).filter(x => /^https?:/.test(x)), ev, base, take: take ? base + "take.mp4" : null, takeAt: take && take !== "yes" ? take : null};
    });
    HA[slug] = {p, d: null};
    return p;
  }
  function huntCards(slug, d) {
    if (!d) return `<div data-ha="${esc(slug)}"></div>`;
    const C = [];
    // the finished take (silent take + Tyler's cloned voice, voice/voiceover.sh) to rewatch here
    if (d.take) C.push(card("take", "video", "Take", null, `<video class="ed-take" src="${esc(d.take)}" controls playsinline preload="none" style="width:100%;max-height:70vh;border-radius:8px;background:var(--uto-color-bg-deep)"></video>`, d.takeAt ? sub(esc(exact(d.takeAt))) : ""));
    const nl = d.takes.reduce((n, t) => n + t.lines.length, 0);
    if (d.takes.length) {
      let k = 0;
      const body = `<div class="ed-script">${d.takes.map(t => `<div class="ed-beat"><div class="ed-beat-h"><span class="ed-tk">${t.n}</span><span>${esc(t.name)}</span>${t.secs ? `<span class="ed-sub">${t.secs} s</span>` : ""}<span class="ed-sub">${t.lines.length}</span>${d.tabs[t.n - 1] ? `<a class="ed-link ed-tabref" href="${esc(d.tabs[t.n - 1])}" target="_blank" rel="noopener">${icon("link")}${esc(host(d.tabs[t.n - 1]))}</a>` : ""}</div>
        <ol>${t.lines.map(l => `<li class="nt"><span class="n">${++k}</span><span class="l">${esc(l)}</span></li>`).join("")}</ol></div>`).join("")}</div>`;
      const secs = d.takes.reduce((n, t) => n + (t.secs || 0), 0);
      C.push(card("script", "script", "Script", `${nl} lines`, body, `${sub(d.takes.length + " takes")}${secs ? sub("~" + secs + " s") : ""}${sub(esc(slug), "mono")}`));
    }
    if (d.tabs.length) {
      const body = `<ol class="ed-tabs">${d.tabs.map((u, i) => `<li><span class="ed-tk">${i + 1}</span><a class="ed-tabchip" href="${esc(u)}" target="_blank" rel="noopener" title="${esc(u)}">${icon("link")}<b>${esc(host(u))}</b><span>${esc((() => { try { const x = new URL(u); return (x.pathname + x.search).replace(/\/$/, ""); } catch (e) { return ""; } })())}</span></a></li>`).join("")}</ol>`;
      C.push(card("tabs", "net", "Tabs", d.tabs.length, body, sub("take order")));
    }
    if (d.ev.length) {
      const body = `<div class="ed-ev">${d.ev.map(u => { const f = u.split("/").pop(); const ph = /phone/i.test(f); return `<a class="ed-evi ${ph ? "ph" : ""}" href="${esc(u)}" target="_blank" rel="noopener" title="${esc(f)}"><img src="${esc(u)}" alt="" loading="lazy"><span class="ed-shot-tag">${icon(ph ? "user" : "film")}${esc(f.replace(/\.\w+$/, ""))}</span></a>`; }).join("")}</div>`;
      C.push(card("evidence", "search", "Evidence", d.ev.length, body));
    }
    return C.join("");
  }

  // ---- stage track: Posted -> Built -> Recorded -> Sent. Each stage = a check + its time; a stage's clock stops when the
  // next stage happens, and every clock stops at Sent (no ticking clock after Sent).
  const dur = (a, b) => { const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000)); if (m < 60) return m + " min";
    const h = Math.floor(m / 60), x = m % 60; return h < 24 ? h + " h" + (x ? " " + x + " min" : "") : Math.floor(h / 24) + " d" + (h % 24 ? " " + (h % 24) + " h" : ""); };
  const secs = s => s < 60 ? Math.round(s) + " s" : Math.floor(s / 60) + " min " + String(Math.round(s % 60)).padStart(2, "0") + " s";
  // the proposal on Upwork (Tyler 11-24): its id comes from upwork's send ledger, carried by /api/feed timelines
  const propLink = id => id ? `<a class="ed-prop" href="https://www.upwork.com/nx/proposals/${encodeURIComponent(id)}" target="_blank" rel="noopener">Proposal ↗</a>` : "";
  function track(r) {
    if (!r.tl && !r.st) return "";
    const S = E().steps(r), reached = x => x.state === "done" || x.state === "done_no_time";
    const sent = S[S.length - 1].state === "done", now = new Date().toISOString();
    return `<ol class="ed-track" data-track data-sent="${sent ? 1 : 0}" aria-label="Timeline">${S.map((x, i) => {
      const nx = S.slice(i + 1).find(y => y.state === "done"), at = x.at;
      // clock: this step's time until the next one happened; only the step in progress runs, and nothing runs once Sent
      const clock = !at ? "" : nx ? dur(at, nx.at) : x.key === "sent" || sent ? "" : dur(at, now);
      const run = !!at && !nx && !sent && x.key !== "sent";
      const note = x.key === "recorded" && x.auto_intro ? `<span class="ed-sub gold">Auto intro${x.render_s ? " · " + esc(secs(x.render_s)) + " render" : ""}</span>` : "";
      const scoreNote = x.key === "posted" && x.text_at ? `<span class="ed-sub">text proposal sent ${esc(exact(x.text_at))}${x.at ? " · +" + esc(dur(x.at, x.text_at)) : ""}</span>` : x.key === "recorded" && x.queued_at ? `<span class="ed-sub">queued in Vizier ${esc(exact(x.queued_at))}</span>` : "";
      const when = at ? esc(exact(at)) : x.state === "failed" ? esc(x.why || "failed") : x.state === "running" ? "building" : x.state === "unknown" ? "time not given" : "pending";
      return `<li class="ed-ts ${reached(x) ? "on" : ""} ${x.state === "failed" ? "bad" : ""}" data-stage="${x.key}"><span class="dot">${reached(x) ? icon("check") : x.state === "failed" ? icon("x") : ""}</span>
        <div><b>${x.label}</b>${note}${scoreNote}${x.key === "sent" ? propLink(x.proposal_id) : ""}<span class="when">${when}</span>
        ${clock ? `<span class="clk ${run ? "run" : ""}" title="${run ? "running: this step has not ended" : "time in this step"}">${esc(clock)}</span>` : ""}</div></li>`; }).join("")}</ol>`;
  }

  // ONE activity feed (Linear's issue page: everything that happened, oldest first), read from the API row (r.activity): the posting, the build stages with their
  // seconds, the send, what came back.
  function activity(r) {
    const ev = r.activity || [], tl = r.tl || {};
    let prev = null;
    const li = ev.map(e => { const g = prev ? dur(prev, e.at) : ""; prev = e.at;
      return `<li><span class="dot ch">${icon(e.bad ? "x" : "check")}</span><span class="what">${esc(e.what)}${e.note ? ` <span class="ed-dim">${esc(e.note)}</span>` : ""}${e.proposal_id ? propLink(e.proposal_id) : ""}</span>${g ? `<span class="ed-dim" title="time from the previous event">+${esc(g)}</span>` : ""}<span class="ed-sp"></span>${e.seconds != null ? `<span class="ed-dim" title="seconds this step ran">${esc(secs(e.seconds))}</span>` : ""}${sub(esc(exact(e.at)), e.bad ? "warn" : "")}</li>`; }).join("");
    const stuck = tl.stuck ? `<div class="ed-kv" style="margin-top:10px;color:var(--warn,var(--uto-color-geist-gray-600))" data-stuck="1">Stuck: ${esc(tl.stuck.hours)} h at "${esc(tl.stuck.stage)}", budget ${esc(tl.stuck.budget_h)} h, waiting for "${esc(tl.stuck.waiting_for)}"</div>` : "";
    const total = tl.run?.ready_min != null ? `<div class="ed-kv" style="margin-top:10px">Take ended to ready: <b style="margin-left:4px">${esc(tl.run.ready_min)} min</b></div>` : "";
    // UTO-7704 (Tyler 12-05): the send / outreach events (email 1, demo link, no video ...) live here, not in the VSL section; the slot is filled by reviewLoad
    const c = card("activity", "log", "Activity", ev.length, `<ol class="ed-tl act">${li}</ol>${stuck}${total}<div data-seq-slot></div>`);
    return ev.length ? c : c.replace("<details ", "<details hidden data-seq-only ");
  }

  // ---- foldable sections: the VSL that was sent, and its analysis (the per-job VSL view, formerly the vsls site)
  const OPEN = new Set(["vsl", "data", "analysis", "resume"]);   // Tyler 12-01 card: VSL, Data and Analysis are open when the page opens
  const fold = (key, ic, title, extra, body) => `<details class="ed-card ed-fold" data-card="${key}" data-in${OPEN.has(key) ? " open" : ""}><summary><span class="ed-ch">${icon(ic)}${esc(title)}</span><span class="ed-sp"></span>${extra || ""}<span class="chev"></span></summary><div class="ed-body">${body}</div></details>`;
  const identBox = r => { const d = r.ident; if (!d) return "";
    const mode = {auto: "auto", recorded: "recorded", claimed: "claimed (recorded)"}[d.mode] || "", m = d.minutes == null ? "n/a" : d.minutes >= 120 ? (d.minutes / 60).toFixed(1) + " h" : d.minutes + " min";
    return `<div class="ed-row" data-ident style="display:block;margin:0 0 10px;padding:8px 10px;border:1px solid var(--uto-color-geist-gray-300);border-radius:8px;font-size:12.5px;line-height:1.45"><div style="font-weight:600;overflow-wrap:anywhere">${esc(d.title)}</div><div>Job <span class="mono">${esc(d.job_id || "no id")}</span> · ${esc(d.type)}${mode ? " · " + mode : ""}</div><div>Variant <b>${esc(d.variant_id || "not recorded")}</b>${d.variant_name ? " · " + esc(d.variant_name) : ""} · version ${d.version == null ? "?" : esc(d.version)} · post to video ${esc(m)}</div></div>`; };
  function vslCards(r) {
    const v = r.tl?.vsl;
    if (!v) {   // ask 5638: opening a hunt always shows its VSL: the row's real phase, never blank
      const L = {waiting: "Intro queued", due: "Intro sending now", not_ready: "Building", ready: "Ready to record", recording: "Recording", queued: "Queued", sent: "Sent", recorded: "Recorded", record: "Ready to record"};
      const done = k => (r.tl?.steps || []).find(x => x.key === k && (x.state === "done" || x.at));
      const ph = r.vsl ? (L[r.vsl] || r.vsl) : done("recorded") ? "Recorded" : "Reusable VSL ready (none recorded for this hunt yet)";
      return [fold("vsl", "video", "VSL", sub(esc(ph)), `<div class="ed-row"><span class="ed-kv">${esc(ph)}</span></div>`)];
    }
    const C = [];
    if (v.url) C.push(fold("vsl", "video", "VSL", v.sent_at ? sub("sent " + esc(exact(v.sent_at))) : "",
      identBox(r) + `<video class="ed-take" src="${esc(/^\/api\//.test(v.url) ? EE_API + v.url : v.url)}" controls playsinline preload="none" style="width:100%;max-height:70vh;border-radius:8px;background:var(--uto-color-bg-deep)"></video>
       <div data-review-slot="${esc(r.id)}"></div>`));
    const kv = [["Status", r.status], ["Proposal", v.proposal_id], ["Sent", v.sent_at && exact(v.sent_at)], ["Bid", v.bid_usd != null ? "$" + v.bid_usd : null],
      ["Connects", v.connects], ["Video", v.file], ["Kind", v.file ? (v.auto_intro ? "Auto intro" : "Recorded by hand") : null],
      ["Length", v.length_s && secs(v.length_s)], ["Intro", v.intro_s && secs(v.intro_s)], ["Size", v.size_mb && v.size_mb + " MB"], ["Voice", v.voice],
      ["Rendered", v.rendered_at && exact(v.rendered_at)], ["Render time", v.render_s && secs(v.render_s)], ["Checksum", v.sha], ["Note", v.note]].filter(([, x]) => x != null && x !== "");
    C.push(fold("analysis", "log", "Analysis", sub(esc(kv.length + " facts")), `<dl class="ed-an">${kv.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join("")}</dl>`));
    return C;
  }
  // ---- Data (Tyler 12-01 ~23:25 ET): how this hunt's one-shot and VSL were generated, six labelled parts read from the package's generation.json
  // (oneshot/upwork/generation_record.py). The same fold as VSL (same width, same header, same 70vh body), lazy-loaded on first open.
  const GEN = [["script", "1 Script", "generator, prompt file, post inputs, resource-kit entries, checks, final text"], ["intro", "2 Intro clip", "the reusable intro and why it matched"],
    ["voice", "3 AI voice", "engine, model build, reference clip, settings, where it ran"], ["mvp", "4 MVP", "builder system, copied app, kits, stack, where it ran"],
    ["diagram", "5 Architecture diagram", "diagram system, tools, sources, stack, files"], ["table", "6 Sentence to browser movement", "script line, time, browser action"]];
  const genKey = r => r.job_tag || r.jobid || r.job_id || "";
  const dataCard = r => genKey(r) ? fold("data", "log", "Data", sub("how the VSL was generated"), `<div class="ed-gen" data-gen-key="${esc(genKey(r))}"><span class="ed-dim">Opens to load the generation record.</span></div>`) : "";
  const gv = v => v == null || v === "" ? "none" : v === "unknown" ? "not recorded" : typeof v === "object" ? JSON.stringify(v) : String(v);
  const BIG = {script: ["final_script"], diagram: ["architecture_yaml"], table: ["rows", "markdown"]};
  function genSection(k, d) {
    if (!d) return `<div class="ed-dim">Not recorded.</div>`;
    const big = BIG[k] || [], flat = Object.entries(d).filter(([n, v]) => !big.includes(n) && (v == null || typeof v !== "object")).map(([n, v]) => [n, v]);
    const nested = Object.fromEntries(Object.entries(d).filter(([n, v]) => !big.includes(n) && v != null && typeof v === "object"));
    const pre = t => `<pre class="ed-genpre">${esc(t)}</pre>`;
    let h = flat.length ? `<dl class="ed-an">${flat.map(([n, v]) => `<dt>${esc(n.replace(/_/g, " "))}</dt><dd class="${v === "unknown" ? "ed-dim" : ""}">${esc(gv(v))}</dd>`).join("")}</dl>` : "";
    if (Object.keys(nested).length) h += `<div class="ed-genlbl">JSON</div>${pre(JSON.stringify(nested, null, 2))}`;
    if (k === "script") for (const [f, t] of Object.entries(d.final_script || {})) h += `<div class="ed-genlbl">${esc(f)}</div>${pre(t ?? "none")}`;
    if (k === "diagram") h += `<div class="ed-genlbl">architecture.yaml</div>${pre(d.architecture_yaml ?? "none")}`;
    if (k === "table") h += `<div class="ed-gentbl"><table><thead><tr><th>#</th><th>Script line</th><th>Time</th><th>Tab</th><th>Browser action</th></tr></thead><tbody>${(d.rows || []).map(x => `<tr><td>${esc(x.n)}</td><td>${esc(x.line)}</td><td>${esc(x.start_s)}-${esc(x.end_s)} s</td><td>${esc(x.tab)}</td><td>${esc(x.browser_action)}${x.target ? ` <span class="ed-dim">(${esc(x.target)})</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
    return h;
  }
  function genBody(g) {
    const head = `<div class="ed-row" style="margin-bottom:10px"><span class="ed-kv mono">${esc(g.slug)}</span>${g.backfilled ? `<span class="ed-kv">backfilled from the package files, ${esc(exact(g.generated_at))}</span>` : `<span class="ed-kv">written by the render, ${esc(exact(g.generated_at))}</span>`}</div>`;
    return head + GEN.map(([k, t, sb]) => `<details class="ed-gens" open><summary><b>${esc(t)}</b><span class="ed-dim">${esc(sb)}</span></summary><div class="ed-gensb">${genSection(k, g[k])}</div></details>`).join("");
  }
  function loadGen(d) {
    const box = d.querySelector("[data-gen-key]"); if (!box || box.dataset.done) return;
    box.dataset.done = "1"; box.innerHTML = `<span class="ed-dim">Loading.</span>`;
    const get = async n => { const r = await fetch(EE_URL("/api/generation/" + encodeURIComponent(box.dataset.genKey)), {cache: "no-store"}); return r.status >= 500 && n < 3 ? (await new Promise(z => setTimeout(z, 1500)), get(n + 1)) : r; };   // a deploy restart is a 503 for a second: retry
    get(0).then(async res => {
      if (res.status === 404 && CURR?.oneshotJob) { box.innerHTML = buildFacts({}, CURR); return; }   // the job's own stage rows still answer the build facts
      if (!res.ok) throw new Error(res.status === 404 ? "Not built yet: this hunt has no package." : "Not readable (" + res.status + ").");
      box.innerHTML = buildFacts(await res.json(), CURR) ;
    }).catch(x => { box.dataset.done = ""; box.innerHTML = `<span class="ed-dim">${esc(x.message || x)}</span>`; });
  }
  document.addEventListener("toggle", e => { const d = e.target; if (d.matches && d.matches('details[data-card="data"]') && d.open) loadGen(d); }, true);
  let CURR = null;
  const nr = (v, note) => v == null || v === "" || v === "unknown" ? `not recorded${note ? " (" + note + ")" : ""}` : typeof v === "object" ? (v.name || JSON.stringify(v)) : String(v);
  // Data (Tyler 12-01 card): the build facts first, every one a real value or "not recorded", then the six generation parts
  function buildFacts(g, r) {
    const st = (r?.tl?.run?.stages || []), n = x => x && x.seconds != null;
    // the job's own stage rows (oneshot_stages: host, compute, model, usd, start and end) first; the generation record only fills what a row lacks
    const S = (r?.oneshotJob?.stages || []), last = k => [...S].reverse().find(x => x.stage === k) || {}, usd = S.reduce((a, x) => a + (x.usd || 0), 0);
    const models = [...new Set(S.filter(x => x.model && !/^none/.test(x.model)).map(x => x.stage.replace(/^render:/, "") + ": " + x.model))];
    const rows = [["MVP host", nr(last("app").host || g.mvp?.ran_on, g.mvp?.ran_on_note)], ["Diagram host", nr(last("diagram").host || g.diagram?.ran_on, g.diagram?.ran_on_note)], ["Desk used", nr(g.desk || g.script?.desk || g.script?.generator?.desk)],
      ["Remote compute provider", nr(S.find(x => x.compute)?.compute || g.voice?.ran_on, g.voice?.ran_on_note)], ["Voice host", nr(last("render:voice").host || g.voice?.ran_on)],
      ["Models", (models.length ? models : [g.script?.generator?.name && "script: " + g.script.generator.name, g.voice?.model_build && "voice: " + g.voice.model_build, g.mvp?.builder_system?.name && "MVP: " + g.mvp.builder_system.name, g.diagram?.system?.name && "diagram: " + g.diagram.system.name].filter(Boolean)).join(" · ") || "not recorded"],
      ["Voice render time", last("render:voice").seconds != null ? secs(last("render:voice").seconds) : g.voice?.voice_stage_s != null ? secs(g.voice.voice_stage_s) : "not recorded"],
      ["MVP built", last("app").at ? exact(last("app").at) : g.mvp?.built_at ? exact(g.mvp.built_at) : "not recorded"], ["Diagram built", last("diagram").at ? exact(last("diagram").at) : g.diagram?.built_at ? exact(g.diagram.built_at) : "not recorded"],
      ["Cost", usd ? "$" + usd.toFixed(3) : nr(g.cost ?? g.cost_usd)],
      ...st.map(x => ["Stage: " + (x.stage || "?"), (x.at ? exact(x.at) : "time not recorded") + (n(x) ? " · " + secs(x.seconds) : "") + (x.host || x.compute ? " · " + [x.host, x.compute].filter(Boolean).join(" / ") : "") + (x.ok === false ? " · failed" + (x.reason ? ": " + x.reason : "") : "")])];
    return `<div class="ed-genlbl">Build facts</div><dl class="ed-an">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="${/^not recorded/.test(v) ? "ed-dim" : ""}">${esc(v)}</dd>`).join("")}</dl>` + (g.slug ? genBody(g) : `<div class="ed-dim">No generation record for this hunt yet.</div>`);
  }

  // ---- RESTORED (Tyler card 12-01 ~17:10 ET: "bring it back"): the full timeline, the VSL build panel, the numbers row, Script, Recordings, Sends, Replies, Contact, Sources, Dates, Links
  // and Jobs (replaces Agents: "Agents is legacy now, it's moreso jobs"). Every value is the row's real data or says it is not recorded.
  const NR = `<span class="ed-dim">not recorded</span>`;
  const dl = pairs => `<dl class="ed-an">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === "" ? NR : v}</dd>`).join("")}</dl>`;
  const when = at => at ? esc(exact(at)) : "";
  function fullTimeline(r) {
    const A = r.activity || [], f = re => A.find(e => re.test(e.what)), sec = re => { const e = f(re); return e && e.seconds != null ? secs(e.seconds) : ""; };
    const rec = (r.timeline || []).find(x => x.key === "recorded") || {}, bt = (r.timeline || []).find(x => x.key === "built") || {};
    const S = [["Found", r.found || f(/Detected/)?.at, ""], ["Scored", f(/^Targeted$/)?.at, sec(/^Targeted$/)], ["Built", bt.at || r.st?.ready_at || f(/^(Built|Ready)$/)?.at, sec(/^(App built|Built)$/)],
      ["Script written", f(/Script written/)?.at, sec(/Script written/)], ["Queued in Vizier", f(/Queued in Vizier/)?.at || rec.queued_at, ""],
      ["Recorded", rec.at || f(/Video recorded/)?.at, rec.render_s != null ? secs(rec.render_s) + " render" : ""], ["Sent", r.st?.sent_at || f(/Proposal sent$/)?.at, ""], ["Replied", f(/^Reply|replied/i)?.at, ""]];
    let prev = null;
    // UTO-11775: the steps run in the order they happen (queued in Vizier before recorded); the gap is to the latest earlier step, never a "+0 min" from an out-of-order one
    const li = S.map(([label, at, own]) => { const d = at && prev && Date.parse(at) >= Date.parse(prev) ? dur(prev, at) : ""; if (at && (!prev || Date.parse(at) > Date.parse(prev))) prev = at;
      return `<li class="ed-ts ${at ? "on" : ""}" data-stage="${esc(label)}"><span class="dot">${at ? icon("check") : ""}</span><div><b>${esc(label)}</b><span class="when">${at ? esc(exact(at)) : "pending"}</span>${d ? `<span class="clk" title="time since the previous step">+${esc(d)}</span>` : ""}${own ? `<span class="ed-sub">${esc(own)}</span>` : ""}</div></li>`; }).join("");
    return card("fulltimeline", "log", "Timeline", S.filter(x => x[1]).length + "/" + S.length, `<ol class="ed-track" data-fulltimeline>${li}</ol>`);
  }
  function buildPanel(r) {
    const run = r.tl?.run, st = run?.stages || [];
    const body = st.length ? `<ol class="ed-tl act">${st.map(g => `<li><span class="dot ch">${icon(g.ok === false ? "x" : "check")}</span><span class="what">${esc(g.stage)}${g.reason ? ` <span class="ed-dim">${esc(g.reason)}</span>` : ""}</span>${g.seconds != null ? `<span class="ed-dim">${esc(secs(g.seconds))}</span>` : ""}<span class="ed-dim">${g.at ? esc(exact(g.at)) : ""}</span></li>`).join("")}</ol>${run.ready_min != null ? `<div class="ed-kv" style="margin-top:10px">Take ended to ready: <b>${esc(run.ready_min)} min</b></div>` : ""}`
      : `<div class="ed-dim">No build stages are recorded for this hunt yet.</div>`;
    return card("vslbuild", "video", "VSL build", st.length || null, body);
  }
  // Versions (Tyler 12-01 "per version"): one line per version with its catalogue variant, when it rendered, and Tyler's note
  function versionsCard(r) {
    // UTO-7704 (Tyler 12-05): ONE Auto version per hunt, the gold orb plus the exact script he will say (no AI voice, nothing rendered). Older rendered versions stay listed under it.
    const o = r.oneshotJob || {}, A = o.auto, V = (o.versions || []).filter(v => !A || (v.voice !== "ai" && !/^AUTO-/.test(v.variant_id || "")));   // Tyler 12-05 "No AI version": with the Auto stamp, the old AI renders are not listed
    if (!A && !V.length) return "";
    const auto = A ? `<div class="ed-auto" data-auto-version style="display:flex;gap:14px;align-items:flex-start;padding:4px 0 10px"><span class="ed-orb" aria-hidden="true" style="flex:none;width:56px;height:56px;border-radius:50%;background:radial-gradient(circle at 35% 30%,var(--uto-color-accent),var(--uto-color-accent) 55%,var(--uto-color-geist-gray-500));box-shadow:var(--glow)"></span><div style="min-width:0;flex:1"><div><b>${esc(A.label || "Auto")}</b> <span class="ed-dim">gold orb · the exact script you say</span>${A.at ? ` <span class="ed-dim">${esc(exact(A.at))}</span>` : ""}</div><pre class="ed-genpre" data-auto-script style="white-space:pre-wrap;margin:8px 0 0">${esc(A.script)}</pre></div></div>` : "";
    const old = V.length ? `<ol class="ed-tl act">${V.map(v => `<li${o.default_version === v.n ? ' data-default-version' : ''}><span class="dot ch">${icon("video")}</span><span class="what"><b>v${esc(v.n)}</b>${o.default_version === v.n ? ' <span class="sub" title="Opens on this one: the recorded VSL, else the AI circle look">default</span>' : ''} ${v.variant_id ? `<span class="mono">${esc(v.variant_id)}</span>` : `<span class="ed-dim">variant not recorded</span>`}${v.variant_name ? ` <span class="ed-dim">${esc(v.variant_name)}</span>` : ""}${v.variant_version ? ` <span class="ed-dim">variant v${esc(v.variant_version)}</span>` : ""}${v.note ? `<br><span class="ed-sub">Tyler's note${v.note_by && v.note_by !== "tyler" ? " (" + esc(v.note_by) + ")" : ""}: ${esc(v.note)}</span>` : ""}${v.video ? `<br><button type="button" class="pill vs-go" data-ver-send="${esc(v.n)}" hidden>Send this version</button>` : ""}${v.video ? `<br><video class="ed-take" data-version-video src="${esc(EE_API + v.video)}" controls playsinline preload="none" style="width:100%;max-height:60vh;margin-top:6px;border-radius:8px;background:var(--uto-color-bg-deep)"></video>` : ""}</span><span class="ed-dim">${v.rendered_at ? esc(exact(v.rendered_at)) : ""}</span></li>`).join("")}</ol>` : "";
    return card("versions", "video", "Auto versions", (A ? 1 : 0) + V.length, auto + old);
  }
  function numbersRow(r) {
    const A = r.activity || [], sent = A.filter(e => /sent/i.test(e.what) && !/queued/i.test(e.what)).length, v = r.tl?.vsl;
    const fit = (r.nums || []).find(n => n[0] === "fit")?.[1];
    const N = [fit != null && ["fit", fit], ["takes", v?.url ? 1 : 0], v?.length_s != null && ["length", secs(v.length_s)], ["sends", sent], ["replies", r.replyCount ?? A.filter(e => /^Reply/.test(e.what)).length ?? 0]].filter(Boolean);
    return `<div class="ed-row" data-numbers style="margin:10px 0">${N.map(([k, x]) => num(k, x)).join("")}${(r.nums || []).filter(n => n[0] !== "fit").map(([k, x]) => num(k, x)).join("")}</div>`;
  }
  function restoredCards(r) {
    const A = r.activity || [], v = r.tl?.vsl, L = r.raw || {}, T = r.tracker;
    const rec = (r.timeline || []).find(x => x.key === "recorded") || {}, sentS = A.filter(e => /sent/i.test(e.what) && !/queued/i.test(e.what)), reps = A.filter(e => /^Reply/.test(e.what));
    const C = [];
    C.push(card("script", "log", "Script", null, r.founder?.script ? `<a class="ed-link" href="${esc(r.founder.script)}" target="_blank" rel="noopener">${icon("link")}Open the script</a>` + dl([["Script written", when(A.find(e => /Script written/.test(e.what))?.at)], ["Final text", "in Data, 1 Script"]])
      : dl([["Script written", when(A.find(e => /Script written/.test(e.what))?.at)], ["Final text", "in Data, 1 Script"]])));
    C.push(card("recordings", "video", "Recordings", v?.url ? 1 : 0, v?.url ? dl([["Video", esc(v.file || String(v.url).split("/").pop())], ["Kind", v.auto_intro ? "Auto intro" : "Recorded by hand"], ["Length", v.length_s != null ? esc(secs(v.length_s)) : ""], ["Size", v.size_mb ? esc(v.size_mb + " MB") : ""], ["Recorded", when(rec.at)], ["Rendered", when(v.rendered_at)], ["Render time", v.render_s != null ? esc(secs(v.render_s)) : ""]]) : `<div class="ed-dim">No recording yet.</div>`));
    C.push(card("sends", "send", "Sends, as recorded for this hunt", sentS.length, sentS.length ? `<ol class="ed-tl act">${sentS.map(e => `<li><span class="dot ch">${icon("check")}</span><span class="what">${esc(e.what)}${e.proposal_id ? propLink(e.proposal_id) : ""}</span><span class="ed-dim">${esc(exact(e.at))}</span></li>`).join("")}</ol>` : `<div class="ed-dim">Nothing sent yet.</div>`));
    C.push(card("replies", "mail", "Replies", reps.length, reps.length ? `<ol class="ed-tl act">${reps.map(e => `<li><span class="dot ch">${icon("check")}</span><span class="what">${esc(e.what)}</span><span class="ed-dim">${esc(exact(e.at))}</span></li>`).join("")}</ol>` : `<div class="ed-dim">No reply yet${T?.latest ? " · latest event: " + esc(T.latest.kind) + " " + esc(exact(T.latest.at)) : ""}.</div>`));
    C.push(card("contact", "client", "Contact", null, dl([["Client", esc(r.client || "")], ["Location", esc(r.location || "")], ...(r.nums || []).filter(n => ["client spent", "rating", "budget", "bid", "connects", "proposals"].includes(n[0])).map(n => [n[0], esc(n[1])]), ["Job id", esc(r.jobid || r.job_tag || "")]])));
    C.push(card("sources", "net", "Sources", null, dl([["Source", esc(r.source || "")], ["Detected by", esc(L.poller || "")], ["Posted time basis", esc(L.posted_basis || "")], ["Backfilled", L.backfill ? "yes" : "no"], ["Build started", when(L.build_started)], ["Post", r.url ? ext(r.url) : ""]])));
    C.push(card("dates", "log", "Dates", null, dl([["Posted", when(r.ts)], ["Found", when(r.found)], ["Built", when((r.timeline || []).find(x => x.key === "built")?.at)], ["Recorded", when(rec.at)], ["Sent", when(r.st?.sent_at)]])));
    C.push(card("links", "link", "Links", null, `<div class="ed-row">${[r.url && ext(r.url, "Job post"), r.oss?.url && ext(r.oss.url, "Demo"), v?.url && ext(/^\/api\//.test(v.url) ? EE_API + v.url : v.url, "Video file"), v?.proposal_id && propLink(v.proposal_id), r.founder?.script && ext(r.founder.script, "Script")].filter(Boolean).join("") || '<span class="ed-dim">No links recorded.</span>'}</div>`));
    // Jobs (replaces Agents): every fleet job or run that touched this hunt: what, when, status, duration, where it ran
    const runs = (r.tl?.run?.stages || []).map(g => [g.stage, g.at, g.ok === false ? "failed" : "done", g.seconds != null ? secs(g.seconds) : "", [g.host || g.seat || g.ran_on, g.compute, g.model && !/^none/.test(g.model) ? g.model : "", g.usd != null ? "$" + g.usd.toFixed(3) : ""].filter(Boolean).join(" · ")]);
    C.push(card("jobs", "cmd", "Jobs", runs.length || null, runs.length ? `<div class="ed-gentbl"><table><thead><tr><th>What</th><th>When</th><th>Status</th><th>Duration</th><th>Host / compute / model / cost</th></tr></thead><tbody>${runs.map(x => `<tr><td>${esc(x[0])}</td><td>${x[1] ? esc(exact(x[1])) : ""}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${x[4] ? esc(x[4]) : "not recorded"}</td></tr>`).join("")}</tbody></table></div>` : `<div class="ed-dim">No fleet job is recorded against this hunt yet.</div>`));
    return C;
  }
  // the cover letter that was sent (Tyler 11-24: he has never seen one): the exact text, collapsed, next to the VSL
  function letterCard(r) {
    const L = r.tl?.letter; if (!L) return [];
    return [fold("letter", "mail", "Cover letter", L.sent_at ? sub("sent " + esc(exact(L.sent_at))) : "",
      `<pre class="ed-letter" style="white-space:pre-wrap;word-break:break-word;font:inherit;margin:0">${esc(L.text)}</pre>
       <div class="ed-row" style="margin-top:10px">${L.proposal_id ? `<span class="ed-kv mono">proposal ${esc(L.proposal_id)}</span>` : ""}</div>`)];
  }
  // UTO-5572 (Tyler 12-02): the resume that went out within minutes of the post, with the text sent, next to the VSL (which stays held until his review)
  function resumeCard(r) {
    const R = r.resume; if (!R) return [];
    const sent = R.state === "sent", why = sent ? "" : R.hold === "post_too_old" ? "post too old" : R.hold === "sends_disabled" ? "held: sends off" : R.hold === "no_verified_contact" ? "held: no verified contact" : R.state === "dry" ? "dry run" : R.hold || R.state || "not sent";
    // UTO-5785 (Tyler 12-02): the timings of the package: the post, the 5-minute mark the resume is due by, the VSL built (held for his review), the resume sent
    const T = [["posted", R.posted_at], ["resume due", R.due_at], ["VSL ready", R.vsl_ready_at], ["resume sent", R.sent_at]].filter(x => x[1]);
    const timings = T.length ? `<div class="ed-row" style="margin-top:6px;flex-wrap:wrap">${T.map(([k, v]) => `<span class="ed-kv mono">${esc(k)} ${esc(exact(v))}</span>`).join("")}</div>` : "";
    const mins = R.minutes_since_post != null ? `${R.minutes_since_post} min after the post` : "";
    const url = /^https:\/\//.test(R.resume_url || "") ? R.resume_url : null;
    return [fold("resume", "mail", "Resume", sent ? sub("sent " + esc(exact(R.sent_at))) : sub(esc(why), "warn"),
      `<div class="ed-row">${sent ? `<span class="ed-kv">${icon("send")}sent ${esc(exact(R.sent_at))}${mins ? " · " + esc(mins) : ""}</span>` : `<span class="ed-kv">${esc(why)}</span>`}${R.to ? `<span class="ed-kv">to ${esc(R.to)}</span>` : ""}<span class="ed-kv">${R.vsl_held ? "VSL held for review" : "VSL sent"}</span></div>${timings}
       ${url ? `<div class="ed-row" style="margin:8px 0"><a class="ed-sub gold" href="${esc(url)}" target="_blank" rel="noopener">Open resume PDF</a></div><iframe src="${esc(url)}" title="Resume" loading="lazy" style="width:100%;height:60vh;max-height:560px;border:1px solid var(--uto-color-geist-gray-300);border-radius:8px;background:var(--uto-color-accent-hi)"></iframe>` : ""}
       ${R.subject ? `<div class="ed-kv" style="margin:10px 0 4px;font-weight:600;overflow-wrap:anywhere">${esc(R.subject)}</div>` : ""}
       ${R.text ? `<pre class="ed-letter" style="white-space:pre-wrap;word-break:break-word;font:inherit;margin:0">${esc(R.text)}</pre>` : ""}`)];
  }
  document.addEventListener("click", e => {
    const l = e.target.closest("[data-letter-open]");
    if (l) { const d = document.querySelector('details[data-card="letter"]'); if (d) { d.open = true; d.scrollIntoView({behavior: "smooth", block: "center"}); } return; }
    const b = e.target.closest("[data-vsl-open]"); if (!b) return;
    const d = document.querySelector('details[data-card="vsl"]'); if (!d) return;
    d.open = true; d.scrollIntoView({behavior: "smooth", block: "center"});
    const v = d.querySelector("video"); if (v) v.play().catch(() => {});
  });

  // ---- take-over: FULL VSL / INTRO VSL on a hunt. FULL stops the intro countdown, claims the job and loads its script into Vizier
  // (POST /api/take -> take_api.py on Ra). The state line polls GET /api/take every 3 s and counts the intro timer down every second.
  const takeLabel = s => !s || !s.found ? "no package yet"
    : s.state === "waiting" || s.state === "due" ? (s.remaining_s > 0 ? "Intro sends in " : "Intro sends now") : s.label || (s.state === "not_ready" ? "package still building" : s.state);
  // a sent row from the send ledger carries its job id only as the contact name (no contact.job)
  const takeJob = (r, P, done) => String(P?.job || r.contact?.job || (done && /^~\d{10,}$/.test(r.contact?.name || "") ? r.contact.name : "") || "");
  // AB-7 (fleet#2022): the A/B arms this send used, one chip per slot (close.a, l1.b ...), each opening its Eagle Eye kit citation and quote;
  const kitHref = c => { const p = String(c || "").split("#")[0]; return /^(eagle-eye\/)?library\//.test(p) ? "https://github.com/utopia-models/eagle-eye/blob/main/" + p.replace(/^eagle-eye\//, "") : ""; };
  function armChips(s) {
    const A = s && s.arms; if (!A || !A.length) return "";
    return `<div class="ed-row" data-arms style="width:100%;flex-wrap:wrap;gap:4px">${A.map(a => `<details class="ed-armchip" data-arm="${esc(a.arm_id)}" style="display:inline-block;max-width:100%"><summary class="ed-sub" style="cursor:pointer;list-style:none;font-family:ui-monospace,monospace">${esc(a.arm_id)}</summary>
      <div class="ed-kv" style="display:block;white-space:normal;margin-top:4px">${a.kit_quote ? `“${esc(a.kit_quote)}”<br>` : ""}${a.kit_cite ? (kitHref(a.kit_cite) ? `<a href="${esc(kitHref(a.kit_cite))}" target="_blank" rel="noopener">${esc(a.kit_cite)}</a>` : esc(a.kit_cite)) : "arm not in the registry"}</div></details>`).join("")}</div>`;
  }
  // UTO-4758 (study fix A, ui-contract rule 5): the card's state, sent or not and claimed or not (with its place and phase), is the row's ONE state
  // (hunt_state.ts via /api/v2/hunts: row.state.key, row.claim), the same the chip, the pill and the timeline draw. GET /api/take only adds what is not
  // state: the intro countdown, the claim's undo handle (slug, rev), the script in Vizier, the review, the arms and the post-send readout.
  let TAKE = null;   // {id, sent, claim} of the open hunt, from its /api/v2 row
  const takeRow = r => ({id: r.id, sent: r.st?.key === "sent", vstate: r.st?.video?.key, claim: r.claim || {claimed: false, place: null, phase: null}});
  function takeBody(job, s, row) {
    row = row || TAKE || {sent: false, claim: {claimed: false}};
    // a sent hunt has nothing left to take: only what happened after the send
    if (row.sent) return `<div class="ed-row" data-take-job="${esc(job)}" data-sent="1">${sendState(s) || sub(s ? "no post-send record for this send" : "reading the send record", "warn")}${armChips(s)}</div>`;
    // ONE Claim / Undo control, the same pill and the same handler as the hunt row (index.html data-row-full / data-row-undo); the undo handle is the vsl_mode record (s.vsl)
    const v = s && s.vsl && s.vsl.mode === "full" ? s.vsl : null, c = row.claim || {}, claimed = !!c.claimed;
    const ctl = claimed ? (v && v.can && v.can.undo ? `<button type="button" class="pill" data-row-undo="${esc(v.slug)}" data-rev="${esc(v.rev)}">Undo claim</button>` : "")
      : `<button type="button" class="pill vs-go" data-row-full="${esc(job)}" title="Claim this hunt: queues the full script in Vizier. Sends nothing.">Claim</button>${s && !s.found ? sub("not ready: claim now, it builds first") : ""}`;
    // Record now: the claimed script goes on the Vizier prompter (it used to sit on the hunt row)
    const rec = claimed && row.vstate === "record" && (c.phase || (v && v.phase)) !== "recording" ? `<button type="button" class="pill vs-go" data-row-record="${esc(job)}" title="Puts this script on the Vizier prompter. Then press record.">Record now</button>` : "";
    const who = String(c.by || (v && v.by) || ""), chip = claimed ? `<span class="ed-sub gold" data-take-label>${esc((c.phase || (v && v.phase)) === "recording" ? "Recording now" : "Claimed by " + (!who || /^(button|voice|recorder|tyler|policy)$/i.test(who) ? "Tyler" : who.charAt(0).toUpperCase() + who.slice(1)) + ((c.place || (v && v.place)) ? " · #" + (c.place || v.place) + " in Vizier" : ""))}</span>`
      : s && s.found && s.state === "waiting" ? `<span class="ed-sub" data-take-label data-send-at="${esc(s.send_at || "")}">${esc(takeLabel(s))}</span>` : "";
    const voice = claimed && v && v.by === "voice" ? sub("by voice") : "";
    const sc = s && s.script_loaded_at ? sub(`script in Vizier ${time(s.script_loaded_at)}`, "ok") : "";
    return `<div class="ed-row" data-take-job="${esc(job)}">${ctl}${rec}${chip}${voice}${sc}${armChips(s)}</div>`;
  }
  // after the send, this send's viewed / reply / interview, and the counts over every send (GET /api/readout)
  function sendState(s) {
    if (!s || !s.sent_at) return "";
    const one = (k, yes, no) => s[k] ? sub(`${yes} ${time(s[k])}`, "ok") : sub(no, "warn");
    return `<div class="ed-row" data-send-state style="width:100%">${sub(`Sent ${time(s.sent_at)}`, "ok")}${one("viewed", "Viewed", "No view recorded")}${one("replied", "Reply", "No reply recorded")}${one("interview", "Interview", "No interview recorded")}
</div>`;
  }
    // view=1: this hunt is open and visible, so "full VSL on this one" by voice means it
  const takeFetch = (job, init) => fetch("/api/take" + (init ? "" : "?job=" + encodeURIComponent(job) + (document.visibilityState === "visible" ? "&view=1" : "")), init).then(x => x.json()).catch(() => null);
  // the open hunt's row state, re-read every 15 s and right after a claim / undo / record click (EEDetail.rowChanged), so the card follows the one state
  let rowTick = 0, rowDirty = false;
  const rowFetch = id => fetch(EE_URL("/api/v2/hunts/" + encodeURIComponent(id)), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null);
  async function takeRefresh() {
    const el = document.querySelector("[data-take-job]"); if (!el || document.hidden) return;
    if (TAKE && (rowDirty || ++rowTick % 5 === 0)) { rowDirty = false; const id = TAKE.id, h = await rowFetch(id);
      if (h && h.state && TAKE && TAKE.id === id) TAKE = {id, sent: h.state.key === "sent", vstate: h.state.video?.key ?? h.video?.key ?? TAKE.vstate, claim: h.claim || TAKE.claim}; }
    takeFetch(el.dataset.takeJob).then(async s => { const cur = document.querySelector("[data-take-job]"); if (s && cur && cur.dataset.takeJob === el.dataset.takeJob) {
      const keep = [...cur.querySelectorAll("details[data-arm][open]")].map(d => d.dataset.arm);   // an opened arm chip stays open across the 3 s poll
      cur.outerHTML = takeBody(el.dataset.takeJob, s);
      keep.forEach(a => document.querySelectorAll("[data-take-job] details[data-arm]").forEach(d => { if (d.dataset.arm === a) d.open = true; })); } });
  }
  setInterval(takeRefresh, 3000);
  setInterval(() => !document.hidden && document.querySelectorAll("[data-take-label][data-send-at]").forEach(l => {
    const m = /^(Intro sends in|FULL, record within) /.exec(l.textContent);
    if (!l.dataset.sendAt || !m) return;
    const s = Math.max(0, Math.round((Date.parse(l.dataset.sendAt) - Date.now()) / 1000));
    l.textContent = s ? m[1] + " " + String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0") : "Intro sends now";
  }), 1000);
  // ---- Send / Stop (Tyler 12-01 "Build it"): the hunt page is where a Ready video is sent or stopped; the list rows and /review/ only open it.
  // The queue knows whether this hunt is Ready (GET /api/v2/queue/:id, 404 = not in the queue). Send and Stop each take a second tap. No feedback box:
  // iterate happens by Tyler talking to the agent, which calls review_flow iterate; each version and his words show under Versions.
  const qURL = p => p + (EE_TENANT ? "?workspace=" + encodeURIComponent(EE_TENANT) : "");
  // The founder L-14 sequence, prepared (oneshot/founder/prepare_sequence.py): one row per touch with its day and date, the recipient, and what it still waits for.
  const seqHTML = seq => !seq || !seq.length ? "" : `<div class="ed-sec" style="margin-top:12px"><div class="ed-dim" style="margin-bottom:6px">Prepared sequence · every touch goes only when you press Send</div>${seq.map(t => `<div class="ed-row" style="gap:10px;align-items:flex-start;padding:6px 0;border-top:1px solid var(--uto-color-geist-gray-300,var(--uto-color-geist-gray-300))"><span style="min-width:150px"><b>${esc(t.label)}</b><br><span class="ed-dim">${esc(new Date(t.due_at).toLocaleString("en-US", {weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York"}))} ET${t.to ? " · to " + esc(t.to) : ""}</span></span><span style="flex:1;white-space:pre-wrap">${t.waiting ? `<span class="ed-dim">Waiting: ${esc(t.waiting)}</span>` : `<span class="ed-dim">${esc(t.state ? ({sent: "Sent", released: "Released, the desk runs it at its pace", paced: "Paced", warned: "LinkedIn warned: paused", retry: "Retrying", failed: "Failed", blocked: "No desk verb yet", waiting_profile: "Finding the profile", waiting_accept: "Waiting for him to accept", waiting_video: "Waiting for the video"}[t.state] || t.state) : "Ready")}${t.profile ? " · " : ""}</span>${t.profile ? `<a class="ed-dim" href="${esc(t.profile)}" target="_blank" rel="noopener">profile</a>` : ""}${t.result ? `<br><span class="ed-dim">${esc(t.result)}</span>` : ""}`}${t.subject ? `<br><b>${esc(t.subject)}</b>` : ""}${t.body ? "<br>" + esc(t.body) : ""}</span></div>`).join("")}</div>`;
  async function reviewLoad(slot) {
    const id = slot.dataset.reviewSlot;
    const q = await fetch(qURL("/api/v2/queue/" + encodeURIComponent(id)), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null);
    if (!slot.isConnected) return;
    document.querySelectorAll("[data-ver-send]").forEach(x => { x.hidden = !(q && q.status === "ready"); });
    const seq = seqHTML(q && q.sequence);      // UTO-7704: the prepared sequence is Activity's, the VSL slot keeps only the Send / Stop buttons
    document.querySelectorAll("[data-seq-slot]").forEach(x => { x.innerHTML = seq; const c = x.closest("[data-seq-only]"); if (c && seq) c.hidden = false; });
    const app = q && q.application, sendApp = q && q.status !== "ready" && q.status !== "stopped" && q.status !== "sent" && app && /^prepared/.test(app.state || "") && !app.submitted;
    if (sendApp) { slot.innerHTML = `<div class="ed-row" style="margin-top:10px;gap:8px"><button type="button" class="pill vs-go" data-rv="apply">Send application</button><button type="button" class="pill" data-rv="stop">Stop</button><span class="ed-dim" data-rv-msg>Application prepared ${app.post_to_ready_s != null ? Math.round(app.post_to_ready_s) + " s after the post" : ""}; nothing is submitted until you press.</span></div>`; return; }
    slot.innerHTML = (q && q.status === "ready" ? `<div class="ed-row" style="margin-top:10px;gap:8px"><button type="button" class="pill vs-go" data-rv="send">Send</button><button type="button" class="pill" data-rv="stop">Stop</button><span class="ed-dim" data-rv-msg></span></div>` : "");
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-rv], [data-ver-send]"); if (!b) return;
    e.stopPropagation(); e.preventDefault(); if (b.disabled) return;
    const ver = b.dataset.verSend || (b.dataset.rv === "send" ? String(CURR?.oneshotJob?.default_version || "") : "");   // Send sends the version shown: the one tapped, else the hunt's default
    const slot = b.closest("[data-review-slot]") || document.querySelector("[data-review-slot]"), id = slot.dataset.reviewSlot, name = b.dataset.rv || "send", msg = slot.querySelector("[data-rv-msg]"), btns = [...slot.querySelectorAll("button"), ...document.querySelectorAll("[data-ver-send]")];
    if (!b.dataset.armed) { b.dataset.armed = "1"; const t = b.textContent; b.textContent = "Tap again to " + name; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = t; } }, 5000); return; }
    btns.forEach(x => x.disabled = true); msg.textContent = name === "stop" ? "Stopping…" : name === "apply" ? "Submitting the application…" : "Sending…";
    try {
      const res = await fetch(qURL("/api/v2/queue/" + encodeURIComponent(id) + "/" + name), {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(name === "stop" ? {reason: "Stopped by Tyler"} : ver ? {version: Number(ver)} : {})});
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.ok === false) { msg.textContent = j.error || (j.pipeline && j.pipeline.body && j.pipeline.body.error) || "Not done: HTTP " + res.status; btns.forEach(x => { x.disabled = false; }); delete b.dataset.armed; b.textContent = name === "send" ? "Send" : "Stop"; return; }
      msg.textContent = name === "stop" ? "Stopped." : name === "apply" ? "Application submitted (check the row)." : "Sent.";
      window.__eeLive?.refresh?.();   // the buttons stay off: this hunt is no longer Ready
    } catch (err) { msg.textContent = "Could not reach Eagle Eye. Nothing was sent."; btns.forEach(x => { x.disabled = false; }); }
  }, true);
  const reviewPaint = () => document.querySelectorAll("[data-review-slot]").forEach(reviewLoad);

  function render(r, ctx = {}) {
    if (ctx.EE) X = ctx.EE;
    const nav = ctx.nav || ctx || {};
    const P = PKG[slugOf(r)] || null;
    const raw = {};
    const contact = Object.assign({}, r.contact || {}, raw.contact || {});
    const checks = raw.fit && typeof raw.fit === "object" ? Object.entries(raw.fit) : (r.fitChecks ? Object.entries(r.fitChecks) : []);
    const fitN = checks.filter(([, v]) => v).length;
    const hunt = !!r.vsl || r.type === "upwork" || (r.type === "job" && r.oneshot && r.oneshot.kind !== "letter");
    const lab = String(r.oneshot?.label || "");
    const oTakes = +((lab.match(/(\d+) takes/) || [])[1] || 0), oSecs = +((lab.match(/~?(\d+) s\b/) || [])[1] || 0);
    const takes = P?.takes || [];
    const sends = r.sends || [];
    const repl = (r.repl || []).filter(x => x.ts);
    const subs = (r.subs || []).slice();
    const closed = r.closed || !!P?.closedAt;
    const best = takes.reduce((m, t) => Math.max(m, t.s || 0), 0);
    const scriptLines = P?.script ? P.script.beats.reduce((n, b) => n + b.lines.length, 0) : 0;
    const title = P?.client || r.target;

    // ---- top bar: breadcrumb + prev/next (Linear) ----
    const top = `<div class="ed-top">
      <button data-close class="ed-back" title="Esc">${icon("left")}<span>${esc(nav.view === "roosts" ? "Roosts" : "Hunts")}</span></button>
      <span class="ed-crumb">›</span>${badge(r.type, r)}<span class="ed-crumb-t">${r.job_tag ? `<b data-crumb-id style="font:700 .95em ui-monospace,monospace;margin-right:.45em">#${esc(r.job_tag)}</b>` : ""}${esc(title)}</span>
      <span class="ed-sp"></span>
      <kbd>esc</kbd>
      ${nav.n ? `<span class="ed-pos">${esc(nav.idx)} / ${esc(nav.n)}</span>` : ""}
      <button ${nav.prev ? `data-go="${esc(nav.prev)}"` : "disabled"} data-dir="prev" class="ed-nav" title="Previous (k)">${icon("up")}</button>
      <button ${nav.next ? `data-go="${esc(nav.next)}"` : "disabled"} data-dir="next" class="ed-nav" title="Next (j)">${icon("down")}</button>
    </div>`;

    // Tyler 11-22 ~5:00 AM MT: the page leads with the one-shot SYSTEM, then the niche, then the demo and its link (never the URL first)
    const vslChip = r => (r.tl?.vsl?.url ? `<button type="button" class="ed-sub gold ed-vslchip" data-vsl-open title="Open the sent VSL">VSL ▶</button>` : "")
      + (r.tl?.letter ? `<button type="button" class="ed-sub gold ed-vslchip" data-letter-open title="Open the cover letter that was sent">Cover letter</button>` : "");
    const ossHead = r => !r.oss ? "" : `<div class="ed-row ed-oss">${r.oss.key
      ? `<a class="ed-sub gold wrap" href="#" data-oss-system="${esc(r.oss.system)}" data-oss-row="${esc(JSON.stringify({...r.oss, target: r.target}))}" title="Open the one-shot pipeline">${icon("video")}<span class="ed-k">One-shot system:</span>${esc(((s=>String(s||'').replace(/\s+(entire|intro)\s+vsl\b.*$/i,'').replace(/\s+one-shot$/i,'').trim()||String(s||'')))(r.oss.system))}</a>${vslChip(r)}`
        + (r.oss.niche ? sub(`<span class="ed-k">Niche:</span>${esc(r.oss.niche)}`, "wrap") : "")
        + (d => `<span class="ed-sub wrap ${d.ok ? "ok" : d.ok === false ? "warn" : ""}" title="${esc(d.about)}"><span class="ed-k">Demo:</span>${esc(d.say)}</span>`)(E().demoOf(r))
        + (r.oss.url ? ext(r.oss.url, r.oss.state === "MVP live" ? "Open working app" : r.oss.state === "Working demo" ? "Open working version" : "Open diagram") : "")
      : sub(`${esc(r.oss.hunt)} · No one-shot yet`, "warn") + vslChip(r)}</div>`;
    const stNow = r.st || {};
    const head = `<div data-in class="ed-head">
      <div class="ed-tags">${badge(r.type, r)}${stNow.label ? sub(esc(stNow.label), "st s-" + esc(stNow.key)) : ""}${closed ? sub(`${icon("x")}Job closed${P?.closedAt ? " · " + esc(ago(P.closedAt)) : ""}`, "warn") : ""}</div>
      <div class="ed-title">${mark(r)}<h1>${esc(title)}</h1></div>
      ${r.client ? `<div class="ed-kv" data-client style="margin-top:8px">${esc(r.client)}</div>` : ""}
      ${r.roost?.mode === "copilot" || r.roost?.mode === "autopilot" ? `<div class="ed-kv" data-mode="${esc(r.roost.mode)}" style="margin-top:8px">${r.roost.mode === "copilot"
        ? "Copilot: every text is a card to Tyler; nothing sends unprompted" : "Autopilot: the fleet sends within this roost's classes and reports back"}</div>` : ""}
      ${track(r)}${r.tl || r.st ? numbersRow(r) : ""}
    </div>`;

    // ---- cards ----
    const C = [];
    // UTO-6400: a booked call ahead leads the page: when, Meet, topic, tier, prep job, Start build, Queue VSL (filled by opt/calls.js)
    if (window.EECalls) {
      const rr = r.roost || {}, nm = String(r.target || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      C.push(EECalls.card(r.roost ? "roost:" + rr.roostId : null, "item:" + (r.item || rr.itemId), rr.person?.id && "person:" + rr.person.id, nm && "name:" + nm));
    }

    // WORK (was the Plans tab, Tyler 12-03): the build tickets and next touch of the client plan that belongs to this roost
    if (r.roost && EE.data?.plans?.plans) {
      const w = String(r.target || "").toLowerCase().split(/[^a-z0-9]+/).filter(x => x.length > 2), pl = EE.data.plans.plans.filter(p => w.length && w.every(x => String(p.client || "").toLowerCase().includes(x)));
      if (pl.length) C.push(card("work", "check", "Work", pl.length, pl.map(p => `<div class="ed-kv"><b>${esc(p.client)}</b> · ${esc(p.stage)}</div><div class="ed-kv">${esc(p.top_action || "")}</div>${p.next_touch ? `<div class="ed-kv">Next touch: ${esc(p.next_touch.action || "")}${p.next_touch.due ? " · " + esc(EE.exact(p.next_touch.due)) : ""}</div>` : ""}${(p.what_changed || []).slice(0, 5).map(x => `<div class="ed-kv" style="opacity:.8;display:block">${esc(x)}</div>`).join("")}`).join("")));
    }

    // Take over: an Upwork or job-post row with a job id, not sent yet. Upwork rows are type "upwork", not "job"
    // a sent row keeps the card, which then reads viewed / reply / interview from the one-shot record
    TAKE = takeRow(r); rowTick = 0;
    const done = TAKE.sent, tj = takeJob(r, P, done);
    const tk = tj || (typeof rowHunt === "function" ? rowHunt(r) : "");   // an Upwork job by its job id, any other hunt by its script's slug (what the row's Claim used)
    if ((r.type === "upwork" || r.type === "job") && tk) {
      C.push(done ? card("take", "send", "After the send", null, takeBody(tk, null, TAKE))
        : card("take", "video", "Take over", null, takeBody(tk, null, TAKE)));
      setTimeout(takeRefresh, 0);
    }

    // ONE activity feed replaces the Timeline and VSL build panels (the header track above is the one timeline); the VSL and the cover letter that went out stay
    // fleet#9128: a roost's finished VSL plays on its page
    if (r.video && !r.tl) C.push(fold("vsl", "video", "VSL", sub(esc(r.video.title)), `<video class="ed-take" src="${esc(/^\/api\//.test(r.video.url) ? EE_API + r.video.url : r.video.url)}" controls playsinline preload="none" style="width:100%;max-height:70vh;border-radius:8px;background:var(--uto-color-bg-deep)"></video>`).replace("<details ", "<details open "));
    if (r.tl || r.st) { CURR = r; C.push(fullTimeline(r), activity(r), buildPanel(r), versionsCard(r)); const vc = vslCards(r); C.push(vc[0], ...resumeCard(r), dataCard(r), ...vc.slice(1), ...letterCard(r), ...restoredCards(r)); setTimeout(reviewPaint, 0); setTimeout(() => { const d = document.querySelector('details[data-card="data"]'); if (d && d.open) loadGen(d); }, 0); }

    // Signal
    {
            const chips = (P?.chips || r.nums || []).filter(([k]) => !(P && k === "fit")).map(([k, v]) => num(k, v)).join("");
      const ck = checks.length ? `<div class="ed-row ed-checks">${checks.map(([k, v]) => `<span class="ed-ck ${v ? "on" : ""}">${icon(v ? "check" : "x")}${esc(k.replace(/_/g, " "))}</span>`).join("")}</div>` : "";
      const meta = [r.location || P?.place, r.kind, (r.type === "job" || r.type === "egypt_jobs") && r.subs?.[0]].filter(Boolean);
      const link = P?.jobUrl || raw.link || r.url;
      const posted = P?.read || raw.signal_at || r.ts;
      const body = `<div class="ed-sig">
          <div class="ed-sig-t">${esc(r.title || r.signal || title)}</div>
          <div class="ed-row">${chips}</div>
          <div class="ed-row ed-meta">${posted ? `<span class="ed-kv">${icon("log")}${r.type === "job" || r.type === "egypt_jobs" ? "posted" : r.type === "application" ? "last step" : "read"} ${time(posted)}</span>` : ""}
            ${meta.map(m => `<span class="ed-kv">${esc(m)}</span>`).join("")}
            ${P?.job || r.contact?.job ? `<span class="ed-kv mono">${esc(P?.job || r.contact.job)}</span>` : ""}
            ${P?.issue ? `<span class="ed-kv mono">${esc(P.issue)}</span>` : ""}
            ${r.proposal ? `<span class="ed-kv mono">${esc(r.proposal)}</span>` : ""}
            ${r.founder?.script ? `<a class="ed-kv" data-founder-script href="${esc(r.founder.script)}" target="_blank" rel="noopener">script ↗</a>` : ""}
            <span class="ed-sp"></span>${raw.url && raw.url !== link ? ext(raw.url) : ""}${ext(link)}</div>${ck}</div>`;
      C.push(card("signal", "log", "Signal", null, body));
    }

    // One-shot
    const o = r.oneshot;
    if (P?.demo || (o && o.kind !== "letter")) {
      const d = P?.demo || {};
      const url = d.url || o?.url;
      const up = d.http ? (d.http < 400) : null;
      const body = `<div class="ed-one">
          ${d.img ? `<a class="ed-shot" href="${esc(d.img)}" target="_blank"><img src="${esc(d.img)}" alt="" loading="lazy"><span class="ed-shot-tag">${icon("film")}architecture.png</span></a>` : ""}
          <div class="ed-one-side">
            ${r.oss?.key ? `<div class="ed-row">${sub(`<span class="ed-k">One-shot system:</span>${esc(r.oss.system)}`, "gold wrap")}${r.oss.niche ? sub(`<span class="ed-k">Niche:</span>${esc(r.oss.niche)}`, "wrap") : ""}</div>` : ""}
            <div class="ed-row">${o ? lab.split(" · ").map((x, i) => sub(i === 0 && o.ok ? `${icon("check")}${esc(x)}` : esc(x), i === 0 ? (o.ok ? "ok" : o.ok === false ? "warn" : "") : "")).join("") : ""}</div>
            ${url ? `<div class="ed-demo">${ext(url, r.oss?.key ? (r.oss.state === "MVP live" ? "Open working app" : r.oss.state === "Working demo" ? "Open working version" : "Open diagram") : undefined)}${up != null ? `<span class="ed-http ${up ? "ok" : "warn"}" title="probed ${esc(exact(d.checked))}"><i></i>${esc(d.http)}${d.host && !up ? " · " + esc(d.host) + " off" : ""}</span>` : ""}</div>` : ""}
            ${o?.file ? `<div class="ed-kv mono">${icon("film")}${esc(o.file)}</div>` : ""}
            ${d.ready ? `<div class="ed-kv">${icon("check")}demo ready ${time(d.ready)}</div>` : ""}
            ${(d.facts || []).length ? `<div class="ed-row">${d.facts.map(([k, v]) => num(k, v)).join("")}</div>` : ""}
            ${(d.stack || []).length ? `<div class="ed-row">${d.stack.map(s => sub(esc(s))).join("")}</div>` : ""}
          </div></div>
          ${d.flow && !d.img ? `<div class="ed-flow">${d.flow.map(n => Array.isArray(n) ? `<span class="fork">${n.map(x => `<span class="node ${/model|claude|llm/i.test(x) ? "ai" : ""}">${esc(x)}</span>`).join("")}</span>` : `<span class="node ${/agent/i.test(n) ? "ai" : /queue/i.test(n) ? "gate" : ""}">${esc(n)}</span>`).join(`<span class="arr">${icon("right")}</span>`)}</div>` : ""}`;
      C.push(card("oneshot", "video", "One-shot", null, body, r.oss?.key ? sub(esc(r.oss.system)) : o?.kind ? sub(esc(o.kind)) : ""));
    }

    // ---- right rail: ONE properties column (Linear): the state, the job, the dates in ET, the one-shot, the links ----
    const S4 = E().steps(r), S = k => S4.find(x => x.key === k) || {};
    const dt = s => s.at ? `${time(s.at)}<span class="ed-dim">${esc(exact(s.at))}</span>` : "";
    const nm = r.nums || [];
    const num1 = k => (nm.find(n => n[0] === k) || [])[1];
    const rail = `<aside class="ed-rail">
      <div data-in class="ed-group"><div class="ed-gh">Properties</div>
        ${prop("Status", stNow.label ? sub(esc(stNow.label), "st s-" + esc(stNow.key)) : "")}
        ${prop("Job", r.job_tag ? `<b data-jobtag style="font-family:ui-monospace,monospace">Job ${esc(r.job_tag)}</b> <span class="ed-dim">say &quot;job ${esc(r.job_tag)}&quot;</span>` : "")}
        ${prop("Source", badge(r.type, r))}
        ${prop("Posted", dt(S("posted")))}
        ${prop("Built", dt(S("built")))}
        ${prop("Recorded", dt(S("recorded")))}
        ${prop(S("sent").label || "Sent", dt(S("sent")) + propLink(S("sent").proposal_id))}
        ${prop("Outcome", r.outcome && r.outcome.key !== "new" ? sub(esc(r.outcome.label), "gold") + (r.outcome.at ? `<span class="ed-dim">${esc(exact(r.outcome.at))}</span>` : "") : "")}
        ${prop("Resume", r.outcome?.resume ? `<span data-resume>${esc(r.outcome.resume.variant || "variant not recorded")}</span>${r.outcome.resume.pdf ? " " + ext(r.outcome.resume.pdf, "PDF") : ""}` : "")}
        ${prop("Found", r.found ? `${time(r.found)}<span class="ed-dim">${esc(exact(r.found))}</span>` : "")}
        ${prop("Fit", num1("fit") != null ? esc(num1("fit")) : "")}
        ${prop("Closed", r.closed ? "yes" : "")}
        ${prop("Detected by", r.raw?.poller ? esc(r.raw.poller) : "")}
        ${prop("Replies", r.replyCount != null ? esc(r.replyCount) : "")}
        ${prop("Client", r.client ? esc(r.client) : "")}
        ${prop("Budget", num1("budget") ? esc(num1("budget")) : "")}
        ${prop("Client spent", num1("client spent") ? esc(num1("client spent")) : "")}
        ${prop("Location", r.location || P?.place ? esc(r.location || P.place) : "")}
        ${prop("One-shot system", !r.oss ? "" : r.oss.key ? sub(icon(r.oss.take === "entire" ? "film" : r.oss.take === "none" ? "link" : "video") + esc(r.oss.system), "gold wrap") : sub(`${esc(r.oss.hunt)} · No one-shot yet`, "warn"))}
        ${prop("Niche", r.oss?.niche ? sub(esc(r.oss.niche), "wrap") : "")}
        ${prop("Demo", r.oss?.key ? (d => `<span class="ed-sub wrap ${d.ok ? "ok" : d.ok === false ? "warn" : ""}" title="${esc(d.about)}">${esc(d.say)}</span>`)(E().demoOf(r)) : "")}
        ${prop("Demo page", r.oss?.url ? ext(r.oss.url, r.oss.state === "MVP live" ? "Working app" : r.oss.state === "Working demo" ? "Working version" : "Diagram") : "")}
        ${prop("Prospect page", /^job/.test(r.type || "") && r.target ? ext("https://tyleryouk.com/for/" + String(r.target).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), "tyleryouk.com/for/" + String(r.target).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) : "")}
        ${prop("Post", ext(P?.jobUrl || raw.link || r.url))}
        ${prop("Website", ext(r.website || raw.url))}
      </div>
    </aside>`;

    return `<div class="ed">${top}<div class="ed-grid"><main class="ed-main"><div class="ed-col">${head}${C.join("")}</div></main>${rail}</div></div>`;
  }

  // j/k and Left/Right walk the feed while the page is open (Esc/back is handled by the app).
  // Up/Down are NOT taken: they scroll the page (11-22: the laptop could not scroll a hunt page by keys).
  document.addEventListener("keydown", e => {
    const pg = document.querySelector("#page");
    if (!pg || pg.hidden || e.target.closest("input,textarea")) return;
    const dir = e.key === "j" || e.key === "ArrowRight" ? "next" : e.key === "k" || e.key === "ArrowLeft" ? "prev" : null;
    if (!dir) return;
    const b = pg.querySelector(`.ed-nav[data-dir="${dir}"][data-go]`);
    if (b) { e.preventDefault(); b.click(); }
  });

  window.EEDetail = {render, PKG, rowChanged: () => { rowDirty = true; setTimeout(takeRefresh, 300); }};
})();
