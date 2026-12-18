// Eagle Eye hunt DETAIL page (full page, Linear issue-view structure: main column + properties rail). Black/gold.
// Contract: the feed page calls window.EEDetail.render(row, {nav: {view, idx, n, prev, next}, EE}) and inserts the HTML.
// Rule (the owner 11-21): no Ask bar, zero sentences. Components carry the data. A card renders only when it has real data.
//
// PKG = the real package files a hunt row points at, read on Ra 2026-11-21 (the snapshot has no per-hunt package data):
//   ai-automation: net/work/vsl/ai-automation/{vsl-90s-context.md, stage.json, demo.md,
//     architecture.yaml, owner-script.md (v15), runsheet.md, ai-automation-architecture.png}; Upwork ledger
//     ~/.claude/state/net/upwork/ledger.jsonl (job_read, demo_ready, vsl_pick, job_private); takes
//     /opt/vsl/2026-11-18/ai-automation-take*.{json,md,mp4} + frames; git log of the package folder; demo host probe 530 at 22:11Z.
//   ai-data: /opt/eagle-eye/data/studio.json (takes, scores, tasks); net/work/vsl/ai-data/{stage.json, vsl-90s-context.md, ai-data-vsl.png}.
(() => {
  const PKG = {};   // no per-hunt fixtures in the UI (they held one tenant's Upwork packages): packages come from the API

  let X = null; // shared.js helpers (EE is a global lexical const, not a window property): ctx.EE first
  const E = () => X || (X = (typeof EE !== "undefined" ? EE : window.EE));
  const esc = s => E().esc(s);
  const icon = (n, c) => E().icon(n, c);
  const ago = ts => E().ago(ts);
  const exact = ts => E().exact(ts);
  const host = u => { try { return new URL(u).host.replace(/^www\./, ""); } catch (e) { return u; } };
  const TYPE = {application: "Application", job: "Job post", egypt_jobs: "Regional jobs", upwork: "Upwork", client: "Client", network: "Network"};
  const ICON = {application: "send", job: "job", egypt_jobs: "job", upwork: "upwork", client: "client", network: "net", warm_prospect: "client", friend: "net", close_friend: "net", owner: "client"};
  // agent avatars: shades of the one palette (/opt/tokens.css), never a new hue
  const AG = {upwork: "var(--uto-color-accent-text)", eagle: "var(--uto-color-accent)"};

  const slugOf = r => {
    const m = String(r.source || "").match(/net\/work\/vsl\/([\w-]+)\//);
    if (m) return m[1];
    const j = r.contact?.job; if (j) for (const k in PKG) if (PKG[k].job === j) return k;
    const t = String(r.target || "").toLowerCase().trim().replace(/\s+/g, "-");
    return PKG[t] ? t : null;
  };

  // ---- atoms ----
  const badge = (t, r) => `<span class="ed-tb ${t}">${icon(ICON[t] || "job")}${esc((r && EE.HUNT_L[r.leadSource]) || TYPE[t] || t)}</span>`;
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
  // S2: the product page (a lead, not an account) hides the fleet's own steps: build, video, script, jobs, record, take-over
  const INT_STEP = /^(built|build|recorded|video|prepared|script)/i, INT_EV = /built|script|diagram|record|video|prepared|alignment|render/i;
  const prop = (k, v) => v ? `<div class="ed-prop"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>` : "";
  const ext = (u, label) => u ? `<a class="ed-link" href="${esc(u)}" target="_blank" rel="noopener">${icon("link")}${esc(label || host(u))}</a>` : "";
  const chOf = c => /upwork/i.test(c) ? "upwork" : /mail|letter/i.test(c) ? "mail" : /linkedin/i.test(c) ? "user" : /call|phone/i.test(c) ? "reply" : "send";


  // ---- stage track: Posted -> Built -> Recorded -> Sent. Each stage = a check + its time; a stage's clock stops when the
  // next stage happens, and every clock stops at Sent (no ticking clock after Sent).
  const dur = (a, b) => { const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000)); if (m < 60) return m + " min";
    const h = Math.floor(m / 60), x = m % 60; return h < 24 ? h + " h" + (x ? " " + x + " min" : "") : Math.floor(h / 24) + " d" + (h % 24 ? " " + (h % 24) + " h" : ""); };
  const secs = s => s < 60 ? Math.round(s) + " s" : Math.floor(s / 60) + " min " + String(Math.round(s % 60)).padStart(2, "0") + " s";
  // the owner 12-17: "Posted to applied 14 min 31 s" / "Found to applied 10 min 20 s", one format everywhere; the raw seconds sit on hover
  const rawSecs = t => { const m = /(?:(\d+) min )?(\d+) s$/.exec(t); return m ? (m[1] ? +m[1] * 60 : 0) + +m[2] : null; };
  const speedHtml = txt => esc(txt).replace(/(Posted|Found) to applied ((?:\d+ min )?\d+ s)/g, (m, k, t) => `<span data-speed="${k.toLowerCase()}" title="${rawSecs(t)} s">${m}</span>`);
  // a step note that carries the speeds: the ATS name as a small label, then two short rows ("Posted to applied 2 h 11 min"); anything else stays a plain chip text
  const longDur = t => { const q = rawSecs(t); if (q == null || q < 3600) return t; const m = Math.round(q / 60), h = Math.floor(m / 60); return h + " h" + (m % 60 ? " " + (m % 60) + " min" : ""); };
  const speedNote = txt => { const re = /(Posted|Found) to applied ((?:\d+ min )?\d+ s)/g, rows = [...String(txt).matchAll(re)]; if (!rows.length) return null;
    const ats = String(txt).split(/\s[·\/]\s|\s·/)[0].replace(re, "").trim();
    return `<span class="ed-speed">${ats && !re.test(ats) && ats.length < 24 ? `<small class="ed-speed-ats">${esc(ats)}</small>` : ""}${rows.map(m => `<span class="ed-speed-row" data-speed="${m[1].toLowerCase()}" title="${rawSecs(m[2])} s">${m[1]} to applied ${esc(longDur(m[2]))}</span>`).join("")}</span>`; };
  // the proposal on Upwork (the owner 11-24): its id comes from upwork's send ledger, carried by /api/feed timelines
  const propLink = id => id ? `<a class="ed-prop" href="https://www.upwork.com/nx/proposals/${encodeURIComponent(id)}" target="_blank" rel="noopener">Proposal ↗</a>` : "";
  // THE PAGE'S TIMELINE (fleet#10562): the server's rebuilt steps (r.tlx.steps), one rail, oldest first. A done step has its time, a queued one its due time (hollow), a failed one its
  // reason (red), a cancelled one is grey. No Recorded, no Queued in Eagle Live: a video never blocks a hunt.
  function track(r) {
    const S = (r.tlx?.steps || []).filter(x => r.account || !INT_STEP.test(x.key));
    if (!S.length) return "";
    const supp = (key) => r.account ? (r.tlx?.supp || []).filter(l => l.after === key).map(l => `<span class="ed-sub ed-supp" data-supp>Video${l.version != null ? " v" + l.version : ""}: ${l.events.map(e => esc(e.what) + " " + esc(exact(e.at))).join(", ")}</span>`).join("") : "";
    return `<ol class="ed-track" data-track aria-label="Timeline">${supp(null) ? `<li class="ed-ts" data-stage="supp-start"><span class="dot"></span><div>${supp(null)}</div></li>` : ""}${S.map((x, i) => {
      const on = x.state === "done", prev = S.slice(0, i).reverse().find(y => y.at), clock = on && x.at && prev ? dur(prev.at, x.at) : "";
      const when = x.at ? esc(exact(x.at)) : x.due_at ? "due " + esc(exact(x.due_at)) : x.state === "failed" ? esc(x.why || "failed") : "pending";
      const note = x.why || x.note ? `<span class="ed-sub${x.state === "failed" ? " gold" : ""}">${speedNote(x.why || x.note) || speedHtml(x.why || x.note)}</span>` : "";
      const sub = x.sub?.length ? `<span class="ed-sub">${x.sub.map(g => esc(g.label)).join(" · ")}</span>` : "";
      return `<li class="ed-ts ${on ? "on" : ""} ${x.state === "failed" ? "bad" : ""} ${x.state}" data-stage="${esc(x.key)}"><span class="dot">${on ? icon("check") : x.state === "failed" ? icon("x") : ""}</span>
        <div><b>${esc(x.label)}</b>${note}${sub}${supp(x.key)}<span class="when">${when}</span>${clock ? `<span class="clk" title="time since the previous step">+${esc(clock)}</span>` : ""}</div></li>`; }).join("")}</ol>`;
  }

  // ONE activity feed (Linear's issue page: everything that happened, oldest first), read from the API row (r.activity): the posting, the build stages with their
  // seconds, the send, what came back.
  // the owner 12-11: stage (sent, no reply), next step, owner: HubSpot's record header (next activity + owner), from r.next and r.reply (v2Hunt)
  function nextCard(r) {
    if (!r.next && !r.reply?.stage) return "";
    const n = r.next, rp = r.reply || {}, when = n?.due_at ? (Date.parse(n.due_at) < Date.now() ? "overdue since " : "due ") + exact(n.due_at) : "";
    const body = `<div class="ed-row" data-next-step>${rp.stage ? `<span class="ed-kv">Stage <b style="margin-left:4px">${esc(rp.stage)}</b>${rp.last_sent_at && !rp.replied ? ` <span class="ed-dim">last sent ${esc(exact(rp.last_sent_at))}</span>` : ""}</span>` : ""}
      ${n ? `<span class="ed-kv">Next step <b style="margin-left:4px">${esc(E().nextWord(n.what))}</b></span>${when ? `<span class="ed-kv"><span class="ed-dim">${esc(when)}</span></span>` : ""}` : ""}</div>`;
    return card("next", "log", "Next step", n ? 1 : 0, body);
  }
  function activity(r) {
    const ev = (r.activity || []).filter(e => r.account || !INT_EV.test(e.what)), tl = r.account ? (r.tl || {}) : {};
    let prev = null;
    const li = ev.map(e => { const g = prev ? dur(prev, e.at) : ""; prev = e.at;
      return `<li><span class="dot ch">${icon(e.bad ? "x" : "check")}</span><span class="what">${esc(e.what)}${e.note ? ` <span class="ed-dim">${speedHtml(e.note)}</span>` : ""}${e.proposal_id ? propLink(e.proposal_id) : ""}</span>${g ? `<span class="ed-dim" title="time from the previous event">+${esc(g)}</span>` : ""}<span class="ed-sp"></span>${e.seconds != null ? `<span class="ed-dim">${esc(e.seconds)} s</span>` : ""}${sub(esc(exact(e.at)), e.bad ? "warn" : "")}</li>`; }).join("");
    const stuck = tl.stuck ? `<div class="ed-kv" style="margin-top:10px;color:var(--warn,var(--ds-red-600))" data-stuck="1">Stuck: ${esc(tl.stuck.hours)} h at "${esc(tl.stuck.stage)}", budget ${esc(tl.stuck.budget_h)} h, waiting for "${esc(tl.stuck.waiting_for)}"</div>` : "";
    const total = tl.run?.ready_min != null ? `<div class="ed-kv" style="margin-top:10px">Take ended to ready: <b style="margin-left:4px">${esc(tl.run.ready_min)} min</b></div>` : "";
    // UTO-7704 (the owner 12-05): the send / outreach events (email 1, demo link, no video ...) live here, not in the VSL section; the slot is filled by reviewLoad
    const c = card("activity", "log", "Activity", ev.length, `<ol class="ed-tl act">${li}</ol>${stuck}${total}<div data-seq-slot></div>`);
    return ev.length ? c : c.replace("<details ", "<details hidden data-seq-only ");
  }

  // ---- foldable sections: the VSL that was sent, and its analysis (the per-job VSL view, formerly the vsls site)
  const OPEN = new Set(["resume"]);   // the owner 12-01 card: VSL, Data and Analysis are open when the page opens
  const fold = (key, ic, title, extra, body) => `<details class="ed-card ed-fold" data-card="${key}" data-in${OPEN.has(key) ? " open" : ""}><summary><span class="ed-ch">${icon(ic)}${esc(title)}</span><span class="ed-sp"></span>${extra || ""}<span class="chev"></span></summary><div class="ed-body">${body}</div></details>`;
  const identBox = r => { const d = r.ident; if (!d) return "";
    const mode = {auto: "auto", recorded: "recorded", claimed: "claimed (recorded)"}[d.mode] || "", m = d.minutes == null ? "n/a" : d.minutes >= 120 ? (d.minutes / 60).toFixed(1) + " h" : d.minutes + " min";
    return `<div class="ed-row" data-ident style="display:block;margin:0 0 10px;padding:8px 10px;border:1px solid var(--ds-gray-400);border-radius:8px;font-size:12.5px;line-height:1.45"><div style="font-weight:600;overflow-wrap:anywhere">${esc(d.title)}</div><div>Job <span class="mono">${esc(d.job_id || "no id")}</span> · ${esc(d.type)}${mode ? " · " + mode : ""}</div><div>Variant <b>${esc(d.variant_id || "not recorded")}</b>${d.variant_name ? " · " + esc(d.variant_name) : ""} · version ${d.version == null ? "?" : esc(d.version)} · post to video ${esc(m)}</div></div>`; };
  function vslCards(r) {
    const v = r.tl?.vsl;
    if (!v) {   // ask 5638: opening a hunt always shows its VSL: the row's real phase, never blank
      const L = {waiting: "Intro queued", due: "Intro sending now", not_ready: "Building", ready: "Ready to record", recording: "Recording", queued: "Queued", sent: "Sent", recorded: "Recorded", record: "Ready to record"};
      const done = k => (r.tl?.steps || []).find(x => x.key === k && (x.state === "done" || x.at));
      const ph = r.vsl ? (L[r.vsl] || r.vsl) : done("recorded") ? "Recorded" : "Reusable VSL ready (none recorded for this lead yet)";
      return [fold("vsl", "video", "VSL", sub(esc(ph)), `<div class="ed-row"><span class="ed-kv">${esc(ph)}</span></div>`)];
    }
    const C = [];
    if (v.url) C.push(fold("vsl", "video", "VSL", v.sent_at ? sub("sent " + esc(exact(v.sent_at))) : "",
      identBox(r) + `<video class="ed-take" src="${esc(/^\/api\//.test(v.url) ? EE_API + v.url : v.url)}" controls playsinline preload="none" style="width:100%;max-height:70vh;border-radius:8px;background:var(--ds-background-200)"></video>
       <div data-review-slot="${esc(r.id)}"></div>`));
    const kv = [["Status", r.status], ["Proposal", v.proposal_id], ["Sent", v.sent_at && exact(v.sent_at)], ["Bid", v.bid_usd != null ? "$" + v.bid_usd : null],
      ["Connects", v.connects], ["Video", v.file], ["Kind", v.file ? (v.auto_intro ? "Auto intro" : "Recorded by hand") : null],
      ["Length", v.length_s && secs(v.length_s)], ["Intro", v.intro_s && secs(v.intro_s)], ["Size", v.size_mb && v.size_mb + " MB"], ["Voice", v.voice],
      ["Rendered", v.rendered_at && exact(v.rendered_at)], ["Render time", v.render_s && secs(v.render_s)], ["Checksum", v.sha], ["Note", v.note]].filter(([, x]) => x != null && x !== "");
    C.push(fold("analysis", "log", "Analysis", sub(esc(kv.length + " facts")), `<dl class="ed-an">${kv.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join("")}</dl>`));
    return C;
  }
  // ---- Data (the owner 12-01 ~23:25 ET): how this lead's one-shot and VSL were generated, six labelled parts read from the package's generation.json
  // (oneshot/upwork/generation_record.py). The same fold as VSL (same width, same header, same 70vh body), lazy-loaded on first open.
  const GEN = [["script", "1 Script", "generator, prompt file, post inputs, resource-kit entries, checks, final text"], ["intro", "2 Intro clip", "the reusable intro and why it matched"],
    ["voice", "3 AI voice", "engine, model build, reference clip, settings, where it ran"], ["mvp", "4 MVP", "builder system, copied app, kits, stack, where it ran"],
    ["diagram", "5 Architecture diagram", "route, who wrote the model, tools, kits, stack, files, where to change it"], ["table", "6 Sentence to browser movement", "script line, time, browser action"]];
  const genKey = r => r.job_tag || r.jobid || r.job_id || "";
  const dataCard = r => fold("data", "log", "Data", sub("script and voice: how the VSL was generated"), genKey(r) ? `<div class="ed-gen" data-gen-key="${esc(genKey(r))}"><span class="ed-dim">Opens to load the generation record.</span></div>` : `<div class="ed-gen">${buildFacts({}, r)}</div>`);
  const gv = v => v == null || v === "" ? "none" : v === "unknown" ? "not recorded" : typeof v === "object" ? JSON.stringify(v) : String(v);
  const BIG = {script: ["final_script"], diagram: ["architecture_yaml"], table: ["rows", "markdown"]};
  function genSection(k, d) {
    if (!d) return `<div class="ed-dim">Not recorded.</div>`;
    const big = BIG[k] || [], flat = Object.entries(d).filter(([n, v]) => !big.includes(n) && (v == null || typeof v !== "object")).map(([n, v]) => [n, v]);
    const strList = v => Array.isArray(v) && v.length && v.every(x => typeof x === "string");   // UTO-13070: tools, kits, code files read as a list, not JSON
    const lists = Object.entries(d).filter(([n, v]) => !big.includes(n) && strList(v));
    const nested = Object.fromEntries(Object.entries(d).filter(([n, v]) => !big.includes(n) && v != null && typeof v === "object" && !strList(v)));
    const pre = t => `<pre class="ed-genpre">${esc(t)}</pre>`;
    let h = flat.length ? `<dl class="ed-an">${flat.map(([n, v]) => `<dt>${esc(n.replace(/_/g, " "))}</dt><dd class="${v === "unknown" ? "ed-dim" : ""}">${esc(gv(v))}</dd>`).join("")}</dl>` : "";
    for (const [n, v] of lists) h += `<div class="ed-genlbl">${esc(n.replace(/_/g, " "))}</div><ul style="margin:2px 0 8px 18px;padding:0">${v.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    if (Object.keys(nested).length) h += `<div class="ed-genlbl">JSON</div>${pre(JSON.stringify(nested, null, 2))}`;
    if (k === "script") for (const [f, t] of Object.entries(d.final_script || {})) h += `<div class="ed-genlbl">${esc(f)}</div>${pre(t ?? "none")}`;
    if (k === "diagram") h += `<div class="ed-genlbl">architecture.yaml</div>${pre(d.architecture_yaml ?? "none")}`;
    if (k === "table") h += `<div class="ed-gentbl"><table><thead><tr><th>#</th><th>Script line</th><th>Time</th><th>Tab</th><th>Browser action</th></tr></thead><tbody>${(d.rows || []).map(x => `<tr><td>${esc(x.n)}</td><td>${esc(x.line)}</td><td>${x.start_s == null ? `<span class="ed-dim">not recorded</span>` : `${esc(x.start_s)}-${esc(x.end_s)} s`}</td><td>${esc(x.tab)}</td><td>${x.browser_action ? esc(x.browser_action) : `<span class="ed-dim">not recorded</span>`}${x.target ? ` <span class="ed-dim">(${esc(x.target)})</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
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
      if (!res.ok) throw new Error(res.status === 404 ? "Not built yet: this lead has no package." : "Not readable (" + res.status + ").");
      box.innerHTML = buildFacts(await res.json(), CURR) ;
    }).catch(x => { box.dataset.done = ""; box.innerHTML = `<span class="ed-dim">${esc(x.message || x)}</span>`; });
  }
  document.addEventListener("toggle", e => { const d = e.target; if (d.matches && d.matches('details[data-card="data"]') && d.open) loadGen(d); }, true);
  let CURR = null;
  const nr = (v, note) => v == null || v === "" || v === "unknown" ? `not recorded${note ? " (" + note + ")" : ""}` : typeof v === "object" ? (v.name || JSON.stringify(v)) : String(v);
  // Data (the owner 12-01 card): the build facts first, every one a real value or "not recorded", then the six generation parts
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
      ...st.map(x => ["Stage: " + (x.stage || "?"), (x.at ? exact(x.at) : "time not recorded") + (n(x) ? " · " + secs(x.seconds) : "") + (x.host || x.compute ? " · " + [x.host, x.compute].filter(Boolean).join(" / ") : "") + (x.ok === false ? " · failed" + (x.reason ? ": " + EE.plain(x.reason) : "") : "")])];
    return `<div class="ed-genlbl">Build facts</div><dl class="ed-an">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="${/^not recorded/.test(v) ? "ed-dim" : ""}">${esc(v)}</dd>`).join("")}</dl>` + (g.slug ? genBody(g) : `<div class="ed-dim">No generation record for this lead yet.</div>`);
  }

  // ---- RESTORED (the owner card 12-01 ~17:10 ET: "bring it back"): the full timeline, the VSL build panel, the numbers row, Script, Recordings, Sends, Replies, Contact, Sources, Dates, Links
  // and Jobs (replaces Agents: "Agents is legacy now, it's moreso jobs"). Every value is the row's real data or says it is not recorded.
  const NR = `<span class="ed-dim">not recorded</span>`;
  const dl = pairs => `<dl class="ed-an">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === "" ? NR : v}</dd>`).join("")}</dl>`;
  const when = at => at ? esc(exact(at)) : "";
  function buildPanel(r) {
    const run = r.tl?.run, st = run?.stages || [];
    const body = st.length ? `<ol class="ed-tl act">${st.map(g => `<li><span class="dot ch">${icon(g.ok === false ? "x" : "check")}</span><span class="what">${esc(g.stage)}${g.reason ? ` <span class="ed-dim">${esc(EE.plain(g.reason))}</span>` : ""}</span>${g.seconds != null ? `<span class="ed-dim">${esc(secs(g.seconds))}</span>` : ""}<span class="ed-dim">${g.at ? esc(exact(g.at)) : ""}</span></li>`).join("")}</ol>${run.ready_min != null ? `<div class="ed-kv" style="margin-top:10px">Take ended to ready: <b>${esc(run.ready_min)} min</b></div>` : ""}`
      : `<div class="ed-dim">No build stages are recorded for this lead yet.</div>`;
    return card("vslbuild", "video", "VSL build", st.length || null, body);
  }
  // Versions (the owner 12-01 "per version"): one line per version with its catalogue variant, when it rendered, and the owner's note
  function versionsCard(r) {
    // UTO-7704 (the owner 12-05): ONE Auto version per hunt, the gold orb plus the exact script he will say (no AI voice, nothing rendered). Older rendered versions stay listed under it.
    const o = r.oneshotJob || {}, A = o.auto, V = (o.versions || []).filter(v => !A || (v.voice !== "ai" && !/^AUTO-/.test(v.variant_id || "")));   // the owner 12-05 "No AI version": with the Auto stamp, the old AI renders are not listed
    if (!A && !V.length) return "";
    const auto = A ? `<div class="ed-auto" data-auto-version style="display:flex;gap:14px;align-items:flex-start;padding:4px 0 10px"><span class="ed-orb" aria-hidden="true" style="flex:none;width:56px;height:56px;border-radius:50%;background:radial-gradient(circle at 35% 30%,var(--uto-color-accent-text),var(--uto-color-accent) 55%,var(--ds-gray-500));box-shadow:0 0 0 1px var(--ds-gray-alpha-500)"></span><div style="min-width:0;flex:1"><div><b>${esc(A.label || "Auto")}</b> <span class="ed-dim">gold orb · the exact script you say</span>${A.at ? ` <span class="ed-dim">${esc(exact(A.at))}</span>` : ""}</div><pre class="ed-genpre" data-auto-script style="white-space:pre-wrap;margin:8px 0 0">${esc(A.script)}</pre></div></div>` : "";
    const old = V.length ? `<ol class="ed-tl act">${V.map(v => `<li${o.default_version === v.n ? ' data-default-version' : ''}><span class="dot ch">${icon("video")}</span><span class="what"><b>v${esc(v.n)}</b>${o.default_version === v.n ? ' <span class="sub" title="Opens on this one: the recorded VSL, else the AI circle look">default</span>' : ''} ${v.variant_id ? `<span class="mono">${esc(v.variant_id)}</span>` : `<span class="ed-dim">variant not recorded</span>`}${v.variant_name ? ` <span class="ed-dim">${esc(v.variant_name)}</span>` : ""}${v.variant_version ? ` <span class="ed-dim">variant v${esc(v.variant_version)}</span>` : ""}${v.note ? `<br><span class="ed-sub">the owner's note${v.note_by && v.note_by !== "owner" ? " (" + esc(v.note_by) + ")" : ""}: ${esc(v.note)}</span>` : ""}${v.video ? `<br><button type="button" class="pill vs-go" data-ver-send="${esc(v.n)}" hidden>Send this version</button>` : ""}${v.video ? `<br><video class="ed-take" data-version-video src="${esc(EE_API + v.video)}" controls playsinline preload="none" style="width:100%;max-height:60vh;margin-top:6px;border-radius:8px;background:var(--ds-background-200)"></video>` : ""}</span><span class="ed-dim">${v.rendered_at ? esc(exact(v.rendered_at)) : ""}</span></li>`).join("")}</ol>` : "";
    return card("versions", "video", "Auto versions", (A ? 1 : 0) + V.length, auto + old);
  }
  // Ask 10776 (multi-threading): every person the fleet reaches at the company, each with their own timeline (Email 1 / 2 / 3, LinkedIn connect, paused on a reply)
  const STEP_LABEL = {email_1: "Utopia email step 1", email_2: "Utopia email step 2", email_3: "Utopia email step 3", linkedin_connect: "LinkedIn connect", paused: "Paused"};
  const SLOT_LABEL = {hiring_manager: "Hiring manager", eng_leader: "Engineering leader", product: "Product / operations", exec: "Executive", founder: "Founder", recruiter: "Recruiter", engineer: "Engineer"};
  function peopleCard(r) {
    const P = r.people || [];
    if (!P.length) return "";
    const touched = P.filter(p => (p.timeline || []).some(t => t.kind !== "paused")).length;
    const body = `<ol class="ed-tl act" data-people>${P.map(p => `<li><span class="dot ch">${icon(p.email ? "mail" : "user")}</span><span class="what"><b>${esc(p.name)}</b> <span class="ed-dim">${esc([p.role, SLOT_LABEL[p.slot]].filter(Boolean).join(" · "))}</span>`
      + `${p.email ? `<br><span class="mono">${esc(p.email)}</span>` : ""}${p.linkedin ? ` ${ext(p.linkedin, "LinkedIn")}` : ""}`
      + `<br>${(p.timeline || []).length ? p.timeline.map(t => `<span class="ed-kv">${esc(STEP_LABEL[t.kind] || t.kind)}${t.state && t.state !== "sent" ? " · " + esc(t.state) : ""}${t.at ? " " + time(t.at) : ""}</span>`).join(" ") : '<span class="ed-dim">Not reached yet</span>'}`
      + `${p.why && p.state !== "paused" ? `<br><span class="ed-dim">${esc(p.why)}</span>` : ""}</span></li>`).join("")}</ol>`;
    return card("people", "user", "People at " + (r.client || r.target || "the company"), touched + " of " + P.length + " reached", body);
  }
  // 12-13 SalesBlaster in Eagle Eye (server/src/salesblaster.ts): a campaign row shows the campaign; a company lead shows each person's email steps with the
  // SalesBlaster mailbox domain they left from, and any SalesBlaster inbox reply naming the company. A figure SalesBlaster does not report says why, never 0.
  const SB_STEP = {email_1: "Sales Blaster email step 1", email_2: "Sales Blaster email step 2", email_3: "Sales Blaster email step 3"};
  function salesblasterCard(r) {
    const S = r.salesblaster;
    if (!S) return "";
    const kv = (k, v) => `<span class="ed-kv">${esc(k)} <b>${esc(v)}</b></span>`;
    const fig = (k, v, why) => v == null ? `<span class="ed-kv">${esc(k)} <span class="ed-dim">not reported${why ? " (" + esc(why) + ")" : ""}</span></span>` : kv(k, v);
    const parts = [];
    if (S.enrolled) parts.push(`<div class="ed-row" data-sb-enrolled>${esc(S.enrolled.line)}</div>`);
    const CS = S.campaigns || [];
    if (CS.length) {
      parts.push(`<div class="ed-row" data-sb-dashboard>${kv("Campaigns", CS.length)} ${kv("Running", S.running ?? 0)} ${kv("Last send", S.last_send || "never")}${S.as_of ? " " + kv("Read", exact(S.as_of)) : ""}</div>`);
      parts.push(`<ol class="ed-tl act" data-sb-campaigns>${CS.map(c => `<li><span class="dot ch">${icon("mail")}</span><span class="what"><b>${esc(c.label || c.name)}</b> <span class="ed-dim">${esc(c.name || "")}</span><br>`
        + `${kv("Status", c.status || "?")} ${c.contacts != null ? kv("Contacts", Number(c.contacts).toLocaleString()) : ""} ${c.senders != null ? kv("Senders", c.senders) : ""} ${kv("Sequence", c.steps ? c.steps + " steps" : "no steps yet")}${c.platform ? " " + kv("Runs in", c.platform) : ""}<br>`
        + `${fig("Sent", c.sent, c.sent_why)} ${fig("Opens", c.opens, c.opens_why)} ${fig("Replies", c.replies, c.replies_why)}</span></li>`).join("")}</ol>`);
      const L = S.limits;
      if (L) parts.push(`<div class="ed-row" data-sb-limits>${kv("Tenants", (L.active ?? "?") + " of " + (L.tenants ?? "?") + " active")} ${kv("Senders warming", (L.senders_warming ?? "?") + " of " + (L.senders ?? "?"))} ${kv("Mailboxes", (L.mailboxes_connected ?? "?") + " of " + (L.mailboxes ?? "?"))}</div>`);
      parts.push(`<div class="ed-row">${kv("Bookings", (S.bookings || []).length)}</div>`);
    }
    if ((S.sends || []).length) parts.push(`<ol class="ed-tl act" data-sb-sends>${S.sends.map(x => `<li><span class="dot ch">${icon("mail")}</span><span class="what"><b>${esc(x.name || "Person")}</b> ${esc(SB_STEP[x.step] || x.step)} ${x.domain ? `<span class="ed-dim">from ${esc(x.domain)}${x.salesblaster ? " · SalesBlaster mailbox" : ""}</span>` : ""}</span>${x.at ? time(x.at) : ""}</li>`).join("")}</ol>`);
    if ((S.replies || []).length) parts.push(`<ol class="ed-tl act" data-sb-replies>${S.replies.map(x => `<li><span class="dot ch">${icon("mail")}</span><span class="what"><b>${esc(x.sender)}</b> replied <span class="ed-dim">${esc(x.subject)}</span><br>${esc(x.text)}</span>${x.at ? time(x.at) : ""}</li>`).join("")}</ol>`);
    if (!parts.length) return "";
    const n = (S.sends || []).length + (S.replies || []).length;
    return card("salesblaster", "mail", "SalesBlaster", S.enrolled ? "step " + S.enrolled.step + " of " + S.enrolled.of : CS.length ? CS.length + " campaigns" : n + (n === 1 ? " event" : " events"), parts.join(""));
  }
  // ADR 0029 item 1: which resume file went out on this lead and when (the founder lane writes it)
  function resumeSentCard(r) {
    const R = r.resumeSent;
    return card("resumesent", "log", "Resume sent", R ? 1 : 0, R ? dl([["File", `<span class="mono">${esc(R.file)}</span>`], ["Sent", when(R.sent_at)], ["Recorded by", esc(R.by || "")]]) : `<div class="ed-dim">No resume recorded for this lead yet.</div>`);
  }
  // Variants as a grid (one tile per version: variant, render time, note, player) beside the list
  function variantsGrid(r) {
    const V = r.oneshotJob?.versions || [];
    if (!V.length) return "";
    return card("variants", "video", "Variants", V.length, `<div class="ed-vgrid" data-variants>${V.map(v => `<div class="ed-vtile"><b>v${esc(v.n)}</b> ${v.variant_id ? `<span class="mono">${esc(v.variant_id)}</span>` : `<span class="ed-dim">variant not recorded</span>`}${v.variant_name ? `<span class="ed-dim">${esc(v.variant_name)}</span>` : ""}${v.at ? `<span class="ed-dim">${esc(exact(v.at))}</span>` : ""}${v.video ? `<video class="ed-take" src="${esc(EE_API + v.video)}" controls playsinline preload="none"></video>` : ""}</div>`).join("")}</div>`);
  }
  // tabs over the cards: Overview | Application | Campaigns | Company (a card's data-card key decides its tab; the owner 12-17, Feature #16384). An Upwork lead keeps its own word, Proposal, for the Campaigns tab.
  const TABS = [["overview", "Overview", null], ["application", "Application", /^(application|resume|resumesent|letter)$/], ["campaigns", "Campaigns", /^(campaigns|campaignplan|people|salesblaster|sends|replies)$/], ["company", "Company", /^(company|contact|sources|signal|why)$/]];
  const tabLabel = (t, r) => t[0] === "campaigns" && r && r.type === "upwork" ? "Proposal" : t[1];
  const tabOf = k => (TABS.find(t => t[2] && t[2].test(k)) || TABS[0])[0];
  const touchesOf = r => (r.campaigns || []).reduce((s, c) => s + (c.touches || 0), 0);
  const hashTab = id => { const m = location.hash.match(/^#\w+\/([\w-]+)\/([\w-]+)/); return m && m[1] === String(id) && TABS.some(t => t[0] === m[2]) ? m[2] : "overview"; };
  const tabBar = (r, cur) => `<nav class="ed-tabs" role="tablist" aria-label="Lead sections" data-tabs>${TABS.map(t => { const n = t[0] === "campaigns" ? touchesOf(r) : 0; return `<button type="button" role="tab" class="ed-tab${t[0] === cur ? " on" : ""}" aria-selected="${t[0] === cur}" tabindex="${t[0] === cur ? 0 : -1}" data-tab="${t[0]}">${esc(tabLabel(t, r))}${n > 0 ? ` <span class="ed-tabn" data-tab-count>${n}</span>` : ""}</button>`; }).join("")}</nav>`;
  // UTO-13097: only a top-level card picks its tab; a card nested in a fold (the Video section) goes with the fold, else it is hidden on every tab
  const tagTabs = cards => cards.map(html => html.replace(/(<(?:section|details)\b[^>]*?)(data-card="([^"]+)")/, (m, a, b, k) => `${a}data-tabc="${tabOf(k)}" ${b}`)).join("");
  function showTab(pg, name, push) {
    const t = pg.querySelector(`.ed-tab[data-tab="${name}"]`); if (!t) return;
    pg.querySelectorAll(".ed-tab").forEach(b => { const on = b === t; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
    pg.querySelectorAll("[data-tabc]").forEach(c => { c.hidden = c.dataset.tabc !== name; });
    if (push) { const m = location.hash.match(/^(#\w+\/[\w-]+)/); if (m) { const h = m[1] + (name === "overview" ? "" : "/" + name); if (h !== location.hash) history.replaceState(history.state, "", h); } }   // the tab rides in the URL hash (#leads/<id>/campaigns); replace, so Back still closes the page
  }
  document.addEventListener("click", e => {
    const t = e.target.closest(".ed-tab[data-tab]"); if (!t) return;
    const pg = t.closest(".ed"); if (pg) showTab(pg, t.dataset.tab, true);
  });
  // arrow keys move between tabs while a tab has focus (the page-level Left/Right still walk the feed from anywhere else)
  document.addEventListener("keydown", e => {
    const t = e.target.closest && e.target.closest(".ed-tab"); if (!t || !/^Arrow(Left|Right)$|^(Home|End)$/.test(e.key)) return;
    const all = [...t.parentElement.querySelectorAll(".ed-tab")], i = all.indexOf(t);
    const n = all[e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
    e.preventDefault(); e.stopImmediatePropagation(); showTab(t.closest(".ed"), n.dataset.tab, true); n.focus();
  }, true);
  addEventListener("hashchange", () => { const pg = document.querySelector("#page .ed"); if (!pg || pg.closest("[hidden]")) return; const m = location.hash.match(/^#\w+\/([\w-]+)/); if (m) showTab(pg, hashTab(m[1]), false); });
  // Application tab (the owner 12-17): what the lead's application record holds (GET /api/v2/leads/:id -> application), only real fields; the resume PDF and the cover letter sit beside it
  function applicationCard(r) {
    if (r.type === "upwork") return "";
    const A = r.application;
    if (A === undefined) return card("application", "send", "Application", null, `<div class="ed-dim ed-skel">Reading the application…</div>`);
    if (!A) return card("application", "send", "Application", 0, `<div class="ed-dim">No application is recorded for this lead.</div>`);
    const sec = (a, b) => a && b && Date.parse(a) <= Date.parse(b) ? (Date.parse(b) - Date.parse(a)) / 1000 : null;
    const speed = (k, a) => { const v = sec(a, A.submitted_at); return v == null ? null : `<span data-speed="${k}" title="${Math.round(v)} s">${esc(secs(v))}</span>`; };
    const RS = A.resume || r.outcome?.resume || null, pdf = RS?.pdf || null, variant = RS?.variant || A.resume_variant || null;
    const resumeRow = pdf || variant ? `${pdf ? `<a class="ed-link" data-app-resume href="${esc(pdf)}" target="_blank" rel="noopener">${icon("link")}Open resume PDF</a>` : ""}${variant ? ` <span class="ed-dim" data-app-variant>${esc(variant)}</span>` : ""}` : null;
    const ans = A.answers || [];
    const body = dl([["State", esc([A.state, A.confirm_state].filter(Boolean).join(" · ") || "")], ["Applied", when(A.submitted_at)], ["Found", when(r.found)], ["Posted to applied", speed("posted", r.ts)], ["Found to applied", speed("found", r.found)], ["Resume", resumeRow]])
      + (resumeRow ? "" : `<div class="ed-dim" data-app-noresume>Resume: not recorded. No resume file is recorded for this application.</div>`)
      + (ans.length ? `<div class="hs-ans-all" data-app-answers>${ans.map(([q, a]) => `<div class="hs-qa"><span class="ed-dim">${esc(q)}</span><div>${esc(a)}</div></div>`).join("")}</div>` : `<div class="ed-dim" data-app-noanswers>No answers recorded for this application.</div>`);
    return card("application", "send", "Application", ans.length || null, body);
  }
  function campaignPlanCard(r) {
    const P = r.campaignPlan; if (!P) return "";
    return card("campaignplan", "send", "Campaign plan", null, dl([["People planned", esc(P.people)], ["Touches planned", esc(P.planned)], ["Minimum", esc(P.min)], ["Short of minimum", esc(P.short)], ["Configured", esc(P.configured)], ["Sent today", P.today ? esc(`${P.today.email ?? 0} email, ${P.today.linkedin ?? 0} LinkedIn`) : null]]));
  }
  function companyCard(r) {
    const CP = r.companyProfile; if (!CP || typeof CP !== "object") return "";
    const val = v => Array.isArray(v) ? v.map(x => typeof x === "object" ? JSON.stringify(x) : String(x)).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);
    const rows = Object.entries(CP).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k.replace(/_/g, " ").replace(/^./, c => c.toUpperCase()), esc(val(v))]);
    return rows.length ? card("company", "client", "Company profile", null, dl(rows)) : "";
  }
  function numbersRow(r) {
    const A = r.activity || [], sent = A.filter(e => /sent/i.test(e.what) && !/queued/i.test(e.what)).length, v = r.tl?.vsl;
    const fit = (r.nums || []).find(n => n[0] === "fit")?.[1];
    const N = [fit != null && ["fit", fit], !r.account ? null : ["takes", v?.url ? 1 : 0], !r.account || v?.length_s == null ? null : ["length", secs(v.length_s)], !r.account ? null : ["sends", sent], ["replies", r.replyCount ?? A.filter(e => /^Reply/.test(e.what)).length ?? 0]].filter(Boolean);
    return `<div class="ed-row" data-numbers style="margin:10px 0">${N.map(([k, x]) => num(k, x)).join("")}${(r.nums || []).filter(n => n[0] !== "fit").map(([k, x]) => num(k, x)).join("")}</div>`;
  }
  // fleet-rnef (UTO-17014): "Video sessions" on every lead and account page: the script written when the session started, the take recorded in it, its render and the send. Only fields the row already carries; none recorded reads as an honest empty state.
  function videoSessions(r) {
    const A = r.activity || [], v = r.tl?.vsl, rec = (r.timeline || []).find(x => x.key === "recorded") || {};
    const sw = A.find(e => /Script written/.test(e.what)), sent = A.find(e => /sent/i.test(e.what) && /video|vsl/i.test(e.what)) || A.find(e => /sent/i.test(e.what) && !/queued/i.test(e.what));
    const script = r.founder?.script ? `<a class="ed-link" href="${esc(r.founder.script)}" target="_blank" rel="noopener">${icon("link")}Open the script</a>` : "";
    if (!sw && !rec.at && !v?.url && !script) return card("vsessions", "video", "Video sessions", 0, `<div class="ed-dim" data-vsessions-empty>No video session yet. The script is written when a session starts.</div>`);
    return card("vsessions", "video", "Video sessions", 1, `<div data-vsession>` + dl([["Script (at session start)", sw ? when(sw.at) + (script ? " · " + script : "") : script],
      ["Take recorded", when(rec.at)], ["Take", v?.url ? esc((v.auto_intro ? "Auto intro" : "Recorded by hand") + (v.length_s != null ? " · " + secs(v.length_s) : "")) : ""],
      ["Rendered", when(v?.rendered_at)], ["Sent", sent ? when(sent.at) : ""]]) + (v?.url ? `<video class="ed-take" src="${esc(/^\/api\//.test(v.url) ? EE_API + v.url : v.url)}" controls playsinline preload="none" style="width:100%;max-height:60vh;margin-top:8px;border-radius:8px;background:var(--ds-background-200)"></video>` : "") + `</div>`);
  }
  function restoredCards(r) {
    const A = r.activity || [], v = r.tl?.vsl, L = r.raw || {}, T = r.tracker;
    const rec = (r.timeline || []).find(x => x.key === "recorded") || {}, sentS = A.filter(e => /sent/i.test(e.what) && !/queued/i.test(e.what)), reps = A.filter(e => /^Reply/.test(e.what));
    const C = [];
    C.push(card("script", "log", "Script", null, r.founder?.script ? `<a class="ed-link" href="${esc(r.founder.script)}" target="_blank" rel="noopener">${icon("link")}Open the script</a>` + dl([["Script written", when(A.find(e => /Script written/.test(e.what))?.at)], ["Final text", "in Data, 1 Script"]])
      : dl([["Script written", when(A.find(e => /Script written/.test(e.what))?.at)], ["Final text", "in Data, 1 Script"]])));
    C.push(card("recordings", "video", "Recordings", v?.url ? 1 : 0, v?.url ? dl([["Video", esc(v.file || String(v.url).split("/").pop())], ["Kind", v.auto_intro ? "Auto intro" : "Recorded by hand"], ["Length", v.length_s != null ? esc(secs(v.length_s)) : ""], ["Size", v.size_mb ? esc(v.size_mb + " MB") : ""], ["Recorded", when(rec.at)], ["Rendered", when(v.rendered_at)], ["Render time", v.render_s != null ? esc(secs(v.render_s)) : ""]]) : `<div class="ed-dim">No recording yet.</div>`));
    C.push(card("sends", "send", "Sends, as recorded for this lead", sentS.length, sentS.length ? `<ol class="ed-tl act">${sentS.map(e => `<li><span class="dot ch">${icon("check")}</span><span class="what">${esc(e.what)}${e.proposal_id ? propLink(e.proposal_id) : ""}</span><span class="ed-dim">${esc(exact(e.at))}</span></li>`).join("")}</ol>` : `<div class="ed-dim">Nothing sent yet.</div>`));
    C.push(card("replies", "mail", "Replies", reps.length, reps.length ? `<ol class="ed-tl act">${reps.map(e => `<li><span class="dot ch">${icon("check")}</span><span class="what">${esc(e.what)}</span><span class="ed-dim">${esc(exact(e.at))}</span></li>`).join("")}</ol>` : `<div class="ed-dim">No reply yet${T?.latest ? " · latest event: " + esc(T.latest.kind) + " " + esc(exact(T.latest.at)) : ""}.</div>`));
    C.push(card("contact", "client", "Contact", null, dl([["Client", esc(r.client || "")], ["Location", esc(r.location || "")], ...(r.nums || []).filter(n => ["client spent", "rating", "budget", "bid", "connects", "proposals"].includes(n[0])).map(n => [n[0], esc(n[1])]), ["Job id", esc(r.jobid || r.job_tag || "")]])));
    C.push(card("sources", "net", "Sources", null, dl([["Source", esc(r.source || "")], ["Detected by", esc(L.poller || "")], ["Posted time basis", esc(L.posted_basis || "")], ["Backfilled", L.backfill ? "yes" : "no"], ["Build started", when(L.build_started)]])));
    C.push(card("dates", "log", "Dates", null, dl([["Posted", when(r.ts)], ["Lead added", when(r.found)], ["Built", when((r.timeline || []).find(x => x.key === "built")?.at)], ["Recorded", when(rec.at)], ["Sent", when(r.st?.sent_at)]])));
    if (r.account) C.push(card("links", "link", "Links", null, `<div class="ed-row">${[r.url && ext(r.url, "Job post"), r.oss?.url && ext(r.oss.url, "Demo"), v?.url && ext(/^\/api\//.test(v.url) ? EE_API + v.url : v.url, "Video file"), v?.proposal_id && propLink(v.proposal_id), r.founder?.script && ext(r.founder.script, "Script")].filter(Boolean).join("") || '<span class="ed-dim">No links recorded.</span>'}</div>`));
    // Jobs (replaces Agents): every fleet job or run that touched this lead: what, when, status, duration, where it ran
    const runs = (r.tl?.run?.stages || []).map(g => [g.stage, g.at, g.ok === false ? "failed" : "done", g.seconds != null ? secs(g.seconds) : "", [g.host || g.seat || g.ran_on, g.compute, g.model && !/^none/.test(g.model) ? g.model : "", g.usd != null ? "$" + g.usd.toFixed(3) : ""].filter(Boolean).join(" · ")]);
    C.push(card("jobs", "cmd", "Jobs", runs.length || null, runs.length ? `<div class="ed-gentbl"><table><thead><tr><th>What</th><th>When</th><th>Status</th><th>Duration</th><th>Host / compute / model / cost</th></tr></thead><tbody>${runs.map(x => `<tr><td>${esc(x[0])}</td><td>${x[1] ? esc(exact(x[1])) : ""}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${x[4] ? esc(x[4]) : "not recorded"}</td></tr>`).join("")}</tbody></table></div>` : `<div class="ed-dim">No fleet job is recorded against this lead yet.</div>`));
    return C;
  }
  // THE JOB PAGE (the owner 12-07, copy Linear's issue page: the title, then the one block of facts that answers "what happened to this job"): the post, the letter that was sent,
  // the demo link, the video with a player, the resume, and the send state in plain words. Every field is one the row already carries; nothing here sends.
  function jobCard(r) {
    const S = EE.sendState(r), L = r.tl?.letter, R = r.resume, v = r.tl?.vsl, O = r.outcome?.resume, cz = EE.cairoAt;
    const state = S ? (S.key === "held" ? S.word : E().stageLabel(S.word) + (S.at ? " " + cz(S.at) + " Cairo" : "")) : (r.account ? (r.st?.label || "Posted") : E().stageLabel(r.st?.label || "Posted")) + (r.st?.why ? ": " + r.st.why : "");
    const letter = L?.text || (R?.state === "sent" ? R.text : "");
    const vurl = v?.url ? (/^\/api\//.test(v.url) ? EE_API + v.url : v.url) : null;
    const pdf = R?.resume_url || O?.pdf || null;
    const row = (k, body, key) => `<div class="jp-row" data-jp="${key}"><span class="jp-k">${k}</span><div class="jp-v">${body}</div></div>`;
    const none = t => `<span class="ed-dim">${esc(t)}</span>`;
    return card("job", "log", "Job", null, `<div class="jp">
      ${row("State", `<b data-jp-state class="jp-state ${S ? S.key : ""}">${esc(state)}</b>`, "state")}
      ${row("Post", `${r.url ? `<a class="ed-link" href="${esc(r.url)}" target="_blank" rel="noopener">${icon("link")}${esc(r.title || r.target)}</a>` : esc(r.title || r.target)}<div class="ed-dim">${[r.client, r.ts ? "posted " + cz(r.ts) + " Cairo" : ""].filter(Boolean).map(esc).join(" · ")}</div>`, "post")}
      ${row("Letter", letter ? `<pre class="ed-letter jp-letter">${esc(letter)}</pre>` : none("No letter sent yet"), "letter")}
      ${row("Demo", r.demoUrl ? ext(r.demoUrl) : none("No demo link"), "demo")}
      ${row("Resume", pdf ? ext(pdf, "Open the resume PDF") + (O?.variant ? `<span class="ed-dim"> · ${esc(O.variant)}</span>` : "") : O?.variant ? esc(O.variant) : none("No resume on this job"), "resume")}
    </div>`);
  }
  // the cover letter that was sent (the owner 11-24: he has never seen one): the exact text, collapsed, next to the VSL
  function letterCard(r) {
    const L = r.tl?.letter; if (!L) return [];
    return [fold("letter", "mail", "Cover letter", L.sent_at ? sub("sent " + esc(exact(L.sent_at))) : "",
      `<pre class="ed-letter" style="white-space:pre-wrap;word-break:break-word;font:inherit;margin:0">${esc(L.text)}</pre>
       <div class="ed-row" style="margin-top:10px">${L.proposal_id ? `<span class="ed-kv mono">proposal ${esc(L.proposal_id)}</span>` : ""}</div>`)];
  }
  // UTO-5572 (the owner 12-02): the resume that went out within minutes of the post, with the text sent, next to the VSL (which stays held until his review)
  function resumeCard(r) {
    const R = r.resume; if (!R) return [];
    const sent = R.state === "sent", why = sent ? "" : R.hold === "post_too_old" ? "post too old" : R.hold === "sends_disabled" ? "held: sends off" : R.hold === "no_verified_contact" ? "held: no verified contact" : R.state === "dry" ? "dry run" : R.hold || R.state || "not sent";
    // UTO-5785 (the owner 12-02): the timings of the package: the post, the 5-minute mark the resume is due by, the VSL built (held for his review), the resume sent
    const T = [["posted", R.posted_at], ["resume due", R.due_at], ["VSL ready", R.vsl_ready_at], ["resume sent", R.sent_at]].filter(x => x[1]);
    const timings = T.length ? `<div class="ed-row" style="margin-top:6px;flex-wrap:wrap">${T.map(([k, v]) => `<span class="ed-kv mono">${esc(k)} ${esc(exact(v))}</span>`).join("")}</div>` : "";
    const mins = R.minutes_since_post != null ? `${R.minutes_since_post} min after the post` : "";
    const url = /^https:\/\//.test(R.resume_url || "") ? R.resume_url : null;
    return [fold("resume", "mail", "Resume", sent ? sub("sent " + esc(exact(R.sent_at))) : sub(esc(why), "warn"),
      `<div class="ed-row">${sent ? `<span class="ed-kv">${icon("send")}sent ${esc(exact(R.sent_at))}${mins ? " · " + esc(mins) : ""}</span>` : `<span class="ed-kv">${esc(why)}</span>`}${R.to ? `<span class="ed-kv">to ${esc(R.to)}</span>` : ""}<span class="ed-kv">${R.vsl_held ? "VSL held for review" : "VSL sent"}</span></div>${timings}
       ${url ? `<div class="ed-row" style="margin:8px 0"><a class="ed-sub gold" href="${esc(url)}" target="_blank" rel="noopener">Open resume PDF</a></div><iframe src="${esc(url)}" title="Resume" loading="lazy" style="width:100%;height:60vh;max-height:560px;border:1px solid var(--ds-gray-400);border-radius:8px;background:var(--ds-gray-1000)"></iframe>` : ""}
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

  // (Eagle products step 3: the take-over / claim / record controls moved to the internal fleet console; the lead page has none of them)
  // ---- Send / Stop (the owner 12-01 "Build it"): the hunt page is where a Ready video is sent or stopped; the list rows and /review/ only open it.
  // The queue knows whether this lead is Ready (GET /api/v2/queue/:id, 404 = not in the queue). Send and Stop each take a second tap. No feedback box:
  // iterate happens by the owner talking to the agent, which calls review_flow iterate; each version and his words show under Versions.
  const qURL = p => p + (EE_TENANT ? "?workspace=" + encodeURIComponent(EE_TENANT) : "");
  // The founder L-14 sequence, prepared (oneshot/founder/prepare_sequence.py): one row per touch with its day and date, the recipient, and what it still waits for.
  const seqHTML = seq => !seq || !seq.length ? "" : `<div class="ed-sec" style="margin-top:12px"><div class="ed-dim" style="margin-bottom:6px">Prepared sequence · every touch goes only when you press Send</div>${seq.map(t => `<div class="ed-row" style="gap:10px;align-items:flex-start;padding:6px 0;border-top:1px solid var(--line,var(--ds-gray-300))"><span style="min-width:150px"><b>${esc(t.label)}</b><br><span class="ed-dim">${esc(new Date(t.due_at).toLocaleString("en-US", {weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo"}))} Cairo${t.to ? " · to " + esc(t.to) : ""}</span></span><span style="flex:1;white-space:pre-wrap">${t.waiting ? `<span class="ed-dim">Waiting: ${esc(t.waiting)}</span>` : `<span class="ed-dim">${esc(t.state ? ({sent: "Sent", released: "Released, the desk runs it at its pace", paced: "Paced", warned: "LinkedIn warned: paused", retry: "Retrying", failed: "Failed", blocked: "No desk verb yet", waiting_profile: "Finding the profile", waiting_accept: "Waiting for him to accept", waiting_video: "Waiting for the video"}[t.state] || t.state) : "Ready")}${t.profile ? " · " : ""}</span>${t.profile ? `<a class="ed-dim" href="${esc(t.profile)}" target="_blank" rel="noopener">profile</a>` : ""}${t.result ? `<br><span class="ed-dim">${esc(t.result)}</span>` : ""}`}${t.subject ? `<br><b>${esc(t.subject)}</b>` : ""}${t.body ? "<br>" + esc(t.body) : ""}</span></div>`).join("")}</div>`;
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
      const res = await fetch(qURL("/api/v2/queue/" + encodeURIComponent(id) + "/" + name), {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(name === "stop" ? {reason: "Stopped by the owner"} : ver ? {version: Number(ver)} : {})});
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.ok === false) { msg.textContent = j.error || (j.pipeline && j.pipeline.body && j.pipeline.body.error) || "Not done: HTTP " + res.status; btns.forEach(x => { x.disabled = false; }); delete b.dataset.armed; b.textContent = name === "send" ? "Send" : "Stop"; return; }
      msg.textContent = name === "stop" ? "Stopped." : name === "apply" ? "Application submitted (check the row)." : "Sent.";
      window.__eeLive?.refresh?.();   // the buttons stay off: this lead is no longer Ready
    } catch (err) { msg.textContent = "Could not reach Eagle Eye. Nothing was sent."; btns.forEach(x => { x.disabled = false; }); }
  }, true);
  const reviewPaint = () => document.querySelectorAll("[data-review-slot]").forEach(reviewLoad);

  // UTO-10735 (the owner 12-08, copy Huntr / Teal job detail): the page leads with the server's one hunt summary (GET /api/v2/leads/:id -> summary, server/src/lead_summary.ts, the
  // same the app draws): company, role, lane, funnel stage, stop reason, one next action; then what was sent with links, then the fit. Video is optional and last.
  const FUNNEL = ["found", "applied", "sent", "replied", "interview"];
  function summaryHead(m) {
    const at = FUNNEL.indexOf(m.stage.key);
    return `<div class="hs-head" data-hs-head>
      ${m.company ? `<div class="hs-co" data-hs-company>${esc(m.company)}</div>` : ""}
      <div class="hs-role" data-hs-role>${esc(m.role)}</div>
      <div class="hs-chips"><span class="ed-dim">${esc(m.lane)}</span>${m.job_ref ? `<span class="ed-dim" data-hs-jobref>Job ${esc(m.job_ref)}</span>` : ""}${FUNNEL.map((k, i) => `<span class="hs-stage ${i === at ? "now" : i < at ? "done" : ""}" data-hs-stage="${k}">${esc(k)}</span>`).join("")}</div>
      ${m.stopped ? `<div class="hs-stop" data-hs-stop>${esc(EE.plain("Stopped: " + (m.stopped.reason || "")))}</div>` : ""}
      <div class="hs-next" data-hs-next><span class="hs-nk">Next</span><b>${m.next.href ? `<a href="${esc(m.next.href)}" target="_blank" rel="noopener">${esc(m.next.text)} ↗</a>` : esc(m.next.text === "Being built; it is sent when ready" ? "Send queued" : m.next.text)}</b></div>
    </div>`;
  }
  function summarySections(m) {
    const sent = m.sent.length ? m.sent.map(it => `<div class="hs-row" data-hs-sent="${esc(it.key)}"><span class="hs-k">${esc(it.label)}</span><span class="hs-v">${it.href ? `<a class="ed-link" href="${esc(it.href)}" target="_blank" rel="noopener">${icon("link")}${esc(it.value || "Open")}</a>` : it.value ? esc(it.value) : ""}</span>${it.text ? `<pre class="ed-letter hs-text">${esc(it.text)}</pre>` : ""}</div>`).join("")
      + (m.answers.length ? `<details class="hs-ans"><summary>Screening answers · ${m.answers.length}</summary>${m.answers.map(([q, a]) => `<div class="hs-qa"><span class="ed-dim">${esc(q)}</span><div>${esc(a)}</div></div>`).join("")}</details>` : "")
      : `<div class="ed-dim">Nothing sent yet.</div>`;
    const fit = `${m.fit.score != null ? `<div class="hs-fit"><b>${esc(m.fit.score)}</b></div>` : `<div class="ed-dim">No score recorded.</div>`}${m.fit.why ? `<div>${esc(m.fit.why)}</div>` : ""}`
      + (m.fit.checks.length ? `<div class="ed-row ed-checks">${m.fit.checks.map(([k, v]) => `<span class="ed-ck ${v ? "on" : ""}">${icon(v ? "check" : "x")}${esc(k.replace(/_/g, " "))}</span>`).join("")}</div>` : "");
    return card("whatsent", "send", "What we sent", null, sent) + card("fit", "check", "Fit", null, fit);
  }
  // the owner 12-12: the lead's full pipeline (server/src/pipeline.ts, the same stages the app draws): found, fit, applied, demo, video, sent, reply, call
  function pipelineCard(h) {
    if (!h.pipeline?.length) return "";
    const body = h.pipeline.map(x => {
      const href = x.href ? esc(x.href) : "";
      const items = (x.key === "outreach" || x.key === "reply") && x.items.length ? x.items.map(it => `<div class="ed-dim">${it.at ? esc(it.at.slice(0, 10)) + " · " : ""}${esc(it.what)}${it.detail ? ": " + esc(it.detail) : ""}</div>`).join("") : "";
      return `<div class="hs-row" data-pipe="${esc(x.key)}" data-state="${esc(x.state)}"><span class="hs-k">${esc(x.label)}</span><span class="hs-v"><span class="${x.state === "done" ? "" : "ed-dim"}">${esc(x.detail || "")}</span>${x.at ? ` <span class="ed-dim">${esc(x.at.slice(0, 10))}</span>` : ""}${href ? ` <a class="ed-link" href="${href}" target="_blank" rel="noopener">${x.key === "video" ? "Play" : "Open"}</a>` : ""}${items}</span></div>`;
    }).join("");
    return card("pipeline", "send", "Pipeline", null, body);
  }
  const WARM = new Map();   // hover prefetch: one request per id, reused by the click that follows within 15 s
  const rowFetch = id => { const w = WARM.get(id); if (w && Date.now() - w.at < 15000) { WARM.delete(id); return w.p; }
    return fetch(EE_URL("/api/v2/leads/" + encodeURIComponent(id)), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null); };
  document.addEventListener("ee:prefetch", e => { const id = e.detail; if (!id || WARM.has(id) || WARM.size > 20) return;
    WARM.set(id, {at: Date.now(), p: fetch(EE_URL("/api/v2/leads/" + encodeURIComponent(id)), {cache: "no-store"}).then(x => x.ok ? x.json() : null).catch(() => null)}); });   // #14179 moved the record queue out and dropped this helper; the lead page's Pipeline card never loaded
  function summaryLoad(slot) {
    const id = slot.dataset.hsId;
    rowFetch(id).then(h => {
      slot.classList.remove("ed-skel"); document.querySelector("[data-hs-body]")?.classList.remove("ed-skel");
      const old = document.querySelector('[data-card="application"]');   // the list row carries no application record; this full read does (a failed read shows the honest empty state)
      if (old && CURR && (!h || String(CURR.id) === String(h.id))) { CURR.application = h?.application || null; const t = document.createElement("template"); t.innerHTML = tagTabs([applicationCard(CURR)]).trim(); const nw = t.content.firstElementChild; if (nw) { nw.hidden = old.hidden; old.replaceWith(nw); } }
      if (!slot.isConnected || !h?.summary) return;
      slot.innerHTML = summaryHead(h.summary);
      const body = document.querySelector("[data-hs-body]"); if (body) body.innerHTML = pipelineCard(h) + summarySections(h.summary);
    });
  }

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
      <button data-close class="ed-back" title="Esc">${icon("left")}<span>${esc(nav.view === "accounts" ? "Accounts" : "Leads")}</span></button>
      <span class="ed-crumb">›</span>${badge(r.type, r)}<span class="ed-crumb-t">${r.job_tag ? `<b data-crumb-id style="font:700 .95em ui-monospace,monospace;margin-right:.45em">#${esc(r.job_tag)}</b>` : ""}${esc(title)}</span>
      <span class="ed-sp"></span>
      <kbd>esc</kbd>
      ${nav.n ? `<span class="ed-pos">${esc(nav.idx)} / ${esc(nav.n)}</span>` : ""}
      <button ${nav.prev ? `data-go="${esc(nav.prev)}"` : "disabled"} data-dir="prev" class="ed-nav" title="Previous (k)">${icon("up")}</button>
      <button ${nav.next ? `data-go="${esc(nav.next)}"` : "disabled"} data-dir="next" class="ed-nav" title="Next (j)">${icon("down")}</button>
    </div>`;

    const stNow = r.st ? {...r.st, label: E().stageLabel(r.st.label)} : {};
    const head = `<div data-in class="ed-head">
      <div class="ed-tags">${badge(r.type, r)}${stNow.label ? sub(esc(stNow.label), "st s-" + esc(stNow.key)) : ""}${closed ? sub(`${icon("x")}Job closed${P?.closedAt ? " · " + esc(ago(P.closedAt)) : ""}`, "warn") : ""}</div>
      <div class="ed-title">${mark(r)}<h1>${esc(title)}</h1></div>
      ${r.client ? `<div class="ed-kv" data-client style="margin-top:8px">${esc(r.client)}</div>` : ""}
      ${r.account && r.typeLabel ? `<div class="ed-kv ed-versions" data-versions style="margin-top:8px">${esc(r.typeLabel)} · ${r.buildV != null ? "Build v" + esc(r.buildV) : "Not built"} · ${r.videoV != null ? "Video v" + esc(r.videoV) : r.leadSource === "investor" ? "no video for this type" : "no video"}</div>` : ""}
      <div data-hs-id="${esc(r.id)}" class="ed-skel ed-skel-h"></div>
      ${track(r)}${r.tl || r.st ? numbersRow(r) : ""}
    </div>`;

    // ---- cards ----
    const C = [];
    // UTO-6400: a booked call ahead leads the page: when, Meet, topic, tier, prep job, Start build, Queue VSL (filled by opt/calls.js)
    if (window.EECalls) {
      const rr = r.account || {}, nm = String(r.target || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      C.push(EECalls.card(r.account ? "account:" + rr.accountId : null, "item:" + (r.item || rr.itemId), rr.person?.id && "person:" + rr.person.id, nm && "name:" + nm));
    }

    // the owner 12-10/12-11 (HubSpot record view): the record's five fields first: last touch, next step (due), who viewed, video (link + views), last reply (opt/record.js)
    if (window.EERecord && r.account) C.push(card("record", "log", "Record", null, EERecord.page(r)));
    C.push(`<div data-hs-body data-tabc="overview" class="ed-skel ed-skel-b"></div>`);   // UTO-10735: What we sent + Fit, filled from the hunt summary (summaryLoad)
    setTimeout(() => document.querySelectorAll("[data-hs-id]").forEach(summaryLoad), 0);
    if (r.tl || r.st) C.push(jobCard(r));   // the owner 12-07: the one block that answers what happened to this job, first


    // ONE activity feed replaces the Timeline and VSL build panels (the header track above is the one timeline); the VSL and the cover letter that went out stay
    if (r.tl || r.st) { CURR = r; C.push(nextCard(r), window.EECampaigns ? EECampaigns.page(r, card) : "", window.EEJourney ? EEJourney.page(r, card) : "", peopleCard(r), salesblasterCard(r), activity(r), buildPanel(r), versionsCard(r), variantsGrid(r), resumeSentCard(r)); const vc = vslCards(r); C.push(vc[0], dataCard(r), ...resumeCard(r), ...vc.slice(1), ...letterCard(r), ...restoredCards(r)); C.push(applicationCard(r), campaignPlanCard(r), companyCard(r)); setTimeout(reviewPaint, 0); setTimeout(() => { const d = document.querySelector('details[data-card="data"]'); if (d && d.open) loadGen(d); }, 0); }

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
            </div>${ck}</div>`;
      C.push(card("signal", "log", "Signal", null, body));
    }
    if (window.EEData && (r.type === "job" || r.leadSource === "cold_apps" || r.leadSource === "founder" || !r.account)) { C.push(EEData.whyCard(r, card)); EEData.mountWhy(r); }   // Feature #16206: which rules this lead passed

    // One-shot
    const o = r.oneshot;
    if (P?.demo || (o && o.kind !== "letter")) {
      const d = P?.demo || {};
      const url = d.url || o?.url;
      const up = d.http ? (d.http < 400) : null;
      const body = `<div class="ed-one">
          ${d.img ? `<a class="ed-shot" href="${esc(d.img)}" target="_blank"><img src="${esc(d.img)}" alt="" loading="lazy"><span class="ed-shot-tag">${icon("film")}architecture.png</span></a>` : ""}
          <div class="ed-one-side">
            ${r.oss?.key ? `<div class="ed-row">${sub(`<span class="ed-k">One-shot system:</span>${esc(EE.HUNT_L[r.leadSource] || r.oss.system)}`, "gold wrap")}${r.oss.niche ? sub(`<span class="ed-k">Niche:</span>${esc(r.oss.niche)}`, "wrap") : ""}</div>` : ""}
            <div class="ed-row">${o ? lab.split(" · ").map((x, i) => sub(i === 0 && o.ok ? `${icon("check")}${esc(x)}` : esc(x), i === 0 ? (o.ok ? "ok" : o.ok === false ? "warn" : "") : "")).join("") : ""}</div>
            ${url ? `<div class="ed-demo">${ext(url, r.oss?.key ? (r.oss.state === "MVP live" ? "Open Demo" : r.oss.state === "Working demo" ? "Open Demo" : "Open System design") : undefined)}${up != null ? `<span class="ed-http ${up ? "ok" : "warn"}" title="probed ${esc(exact(d.checked))}"><i></i>${esc(d.http)}${d.host && !up ? " · " + esc(d.host) + " off" : ""}</span>` : ""}</div>` : ""}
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
        ${prop("Job", r.job_tag ? `<b data-jobtag style="font-family:ui-monospace,monospace">Job ${esc(r.job_tag)}</b>` : "")}
        ${prop("Source", badge(r.type, r))}
        ${prop("Posted", dt(S("posted")))}
        ${r.account ? prop("Built", dt(S("built"))) : ""}
        ${r.account ? prop("Recorded", dt(S("recorded"))) : ""}
        ${prop(S("sent").label || "Sent", dt(S("sent")) + propLink(S("sent").proposal_id))}
        ${prop("Outcome", r.outcome && r.outcome.key !== "new" ? sub(esc(r.outcome.label), "gold") + (r.outcome.at ? `<span class="ed-dim">${esc(exact(r.outcome.at))}</span>` : "") : "")}
        ${r.account ? prop("Resume", r.outcome?.resume ? `<span data-resume>${esc(r.outcome.resume.variant || "variant not recorded")}</span>${r.outcome.resume.pdf ? " " + ext(r.outcome.resume.pdf, "PDF") : ""}` : "") : ""}
        ${r.account ? prop("Resume sent", r.resumeSent ? `<span class="mono">${esc(r.resumeSent.file)}</span>${r.resumeSent.sent_at ? time(r.resumeSent.sent_at) + `<span class="ed-dim">${esc(exact(r.resumeSent.sent_at))}</span>` : ""}` : "") : ""}
        ${prop("Lead added", r.found ? `${time(r.found)}<span class="ed-dim">${esc(exact(r.found))}</span>` : "")}
        ${prop("Fit", num1("fit") != null ? esc(num1("fit")) : "")}
        ${prop("Closed", r.closed ? "yes" : "")}
        ${r.account ? prop("Detected by", r.raw?.poller ? esc(r.raw.poller) : "") : ""}
        ${prop("Replies", r.replyCount != null ? esc(r.replyCount) : "")}
        ${!r.account && typeof EE_UV !== "undefined" ? EE_UV.prop(r.id) : ""}
        ${prop("Client", r.client ? esc(r.client) : "")}
        ${prop("Budget", num1("budget") ? esc(num1("budget")) : "")}
        ${prop("Client spent", num1("client spent") ? esc(num1("client spent")) : "")}
        ${prop("Location", r.location || P?.place ? esc(r.location || P.place) : "")}
        ${r.account ? prop("Build", !r.oss ? "" : r.oss.key ? sub(icon(r.oss.take === "entire" ? "film" : r.oss.take === "none" ? "link" : "video") + esc(EE.HUNT_L[r.leadSource] || r.oss.system), "gold wrap") : sub(`${esc(r.oss.hunt)} · No Build yet`, "warn")) : ""}
        ${r.account ? prop("Niche", r.oss?.niche ? sub(esc(r.oss.niche), "wrap") : "") : ""}
        ${r.account ? prop("Demo", r.oss?.key ? (d => `<span class="ed-sub wrap ${d.ok ? "ok" : d.ok === false ? "warn" : ""}" title="${esc(d.about)}">${esc(d.say)}</span>`)(E().demoOf(r)) : "") : ""}
        ${r.account ? prop("Demo page", r.oss?.url ? ext(r.oss.url, r.oss.state === "MVP live" ? "Working app" : r.oss.state === "Working demo" ? "Working version" : "Diagram") : "") : ""}
        ${r.account ? prop("Prospect page", /^job/.test(r.type || "") && r.target ? ext("https://example.com/for/" + String(r.target).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), "example.com/for/" + String(r.target).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) : "") : ""}
        ${prop("Post", ext(P?.jobUrl || raw.link || r.url))}
        ${!r.account ? prop("Demo", r.demoUrl ? ext(r.demoUrl) : "") : ""}
        ${prop("Website", ext(r.website || raw.url))}
      </div>
    </aside>`;

    // Video is supplemental (the owner 12-08): every video card goes into ONE collapsed section at the bottom
    const VID = /data-card="(vsl|versions|variants|recordings|vslbuild|data|analysis)"/, vids = C.filter(x => VID.test(x.slice(0, 200))), rest = C.filter(x => !VID.test(x.slice(0, 200)));
    if (vids.length) rest.push(`<details class="ed-card ed-fold" data-card="videoopt" data-in><summary><span class="ed-ch">${icon("video")}Video (optional)</span><span class="ed-sp"></span><span class="chev"></span></summary><div class="ed-body">${vids.join("")}</div></details>`);
    rest.push(videoSessions(r));   // fleet-rnef: the video sessions of this lead or account (script at session start, take, render, send), outside the optional fold and kept on the lead page
    C.length = 0; C.push(...rest);
    if (!r.account) {   // S2: the lead page keeps the post, what was sent, fit, next step and activity; the fleet's build, video, script, job and record cards are internal
      const GONE = /^<(section|details)[^>]*data-card="(record|take|script|dates|jobs|oneshot|videoopt|vslbuild|vsl|data|recordings|versions|variants|build|analysis|sources|resumesent)"/;
      for (let i = C.length - 1; i >= 0; i--) if (GONE.test(C[i].trim())) C.splice(i, 1);
    }

    if (!r.account && typeof EE_UV !== "undefined") { const uc = EE_UV.card(r.id, icon("video")); if (uc) C.unshift(uc); }   // Feature #16384: the lead's video in Universe; no video, no card
    const TAB0 = hashTab(r.id);
    return `<div class="ed">${top}<div class="ed-grid"><main class="ed-main"><div class="ed-col">${head}${tabBar(r, TAB0)}${(h => h.replace(/data-tabc="([a-z]+)"/g, (m, t) => t === TAB0 ? m : 'hidden ' + m))(tagTabs(C))}</div></main>${rail}</div></div>`;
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

  window.EEDetail = {render, PKG, rowChanged: () => {}};
})();
