// EAGLE-EYE-1220 #10: no internal file names or server paths on the page ("job_filters.yaml", "answer_truth.py", "/var/lib/eagle-eye/..."): a source that names one reads as plain words
const plainSrc = t => String(t ?? "").replace(/(?:\/var\/lib|\/srv|\/home)\/[\w./-]+/g, "the fleet's records").replace(/\b[\w/.-]*\/?(\w+)\.(py|yaml|yml|json|ts|jsonl|db|csv)\b(\s*\([A-Z_]+\))?/g, "the built-in settings").replace(/(the built-in settings)(,? \1)+/g, "$1");
// The DATA page (the owner 12-16, Feature #16206): everything Eagle Eye uses to find and apply to jobs, in plain words, on one full page. Each card is named by what the user gets:
//   "Jobs I look for" (switches + chips for the job rules, with live counts), "Companies I skip", "Roles and places I want", "My resume" (Google Drive link),
//   "What Eagle Eye says about me when it applies" (owner), "The files behind Eagle Eye" (owner, read-only, with a ready sentence for your agent), and on a lead page "Why Eagle Eye kept this lead".
// Data: GET/POST /api/workspace/job-rules (eagle server, per workspace, RLS) and GET /api/data/page (this UI server, owner only, secrets masked).
// Unknown stays "unknown" and names the source tried; no number here is made up. Prior art: Unleash strategies and playground | https://docs.getunleash.io/concepts/playground | copy
(() => {
  const E = () => (typeof EE !== "undefined" ? EE : window.EE);
  const esc = s => E().esc(s);
  const n = x => Number(x ?? 0).toLocaleString("en-US");
  const ago = t => (t ? E().ago(t) : "never");
  const jget = u => fetch(EE_URL(u)).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "HTTP " + r.status); return d; });
  const jpost = (u, b) => fetch(EE_URL(u), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "HTTP " + r.status); return d; });
  const ORDER = ["role", "remote", "location", "stack", "salary_floor", "company_size"];
  const S = { job: null, page: null, draft: null, classes: null, prof: null, err: {}, busy: {}, msg: {}, fedit: null };
  let timer = 0;

  const chip = (v, key, i) => `<span class="dp-chip">${esc(v)}<button type="button" data-dchip-del="${key}" data-i="${i}" aria-label="Remove ${esc(v)}">×</button></span>`;
  const sw = (on, attr, label) => `<button type="button" role="switch" aria-checked="${on}" aria-label="${esc(label)}" class="dp-sw" ${attr}><i></i></button>`;
  const count = c => !c ? "" : c.include + c.exclude + c.unknown === 0 ? "" : `Keeps <b>${n(c.include)}</b> · drops <b>${n(c.exclude)}</b>${c.unknown ? ` · can't tell <b>${n(c.unknown)}</b>` : ""} of ${n(c.include + c.exclude + c.unknown)} jobs on hand`;

  // the plain-English line of what a filter does with its current values
  const sentence = (k, f) => {
    const l = a => a.length ? a.join(", ") : "…";
    return ({ role: `Keep a job only if its title has: ${l(f.role.any_of)}.`, remote: f.remote.remote_only ? "Keep a job only if it says fully remote." : "Remote and on-site jobs are both kept.",
      location: `Keep a job only if its location names: ${l(f.location.any_of)}.`, stack: `Keep a job only if its text names: ${l(f.stack.any_of)}.`,
      salary_floor: `Drop a job whose stated pay tops out under $${n(f.salary_floor.usd_per_year)} a year. No pay stated: kept.`, company_size: `Keep a job only if the company has at most ${n(f.company_size.max_people)} people.` })[k];
  };
  const TITLE = { role: "Role words", remote: "Remote only", location: "Places", stack: "Tech stack", salary_floor: "Salary floor", company_size: "Company size" };
  const SUGGEST = { role: "roles", location: "locations", stack: "skills" };

  function filterRow(k) {
    const f = S.draft.filters[k], c = S.job.counts.filters[k], hasWords = "any_of" in f;
    const empty = hasWords && !f.any_of.length, unit = k === "salary_floor" ? "a year in USD" : k === "company_size" ? "people at most" : "";
    const sug = SUGGEST[k] ? (S.job.suggest[SUGGEST[k]] || []).filter(w => !f.any_of.some(x => x.toLowerCase() === w.toLowerCase())).slice(0, 10) : [];
    const input = hasWords ? `<div class="dp-chips">${f.any_of.map((v, i) => chip(v, k, i)).join("")}<input class="dp-in" data-dchip-in="${k}" placeholder="${f.any_of.length ? "Add another" : "Type a word, press Enter"}" aria-label="Add to ${TITLE[k]}"></div>${sug.length ? `<div class="dp-sug">${sug.map(w => `<button type="button" data-dchip-add="${k}" data-w="${esc(w)}">+ ${esc(w)}</button>`).join("")}</div>` : ""}`
      : k === "remote" ? "" : `<label class="dp-num"><input type="number" min="0" data-num="${k}" value="${k === "salary_floor" ? f.usd_per_year : f.max_people}" aria-label="${TITLE[k]}"><span>${unit}</span></label>`;
    const cl = empty ? `<span class="dp-dim">Add words to see how many jobs this would keep.</span>` : k === "salary_floor" && !f.usd_per_year ? `<span class="dp-dim">Set an amount to see how many jobs this would drop.</span>` : count(c);
    return `<div class="dp-rule" data-rule="${k}"><div class="dp-rh">${sw(f.enabled, `data-sw="${k}"`, TITLE[k])}<div><b>${TITLE[k]}</b><p>${esc(sentence(k, S.draft.filters))}</p></div></div><div class="dp-rb ${f.enabled ? "" : "off"}">${input}<div class="dp-count" data-count="${k}">${f.enabled ? "" : `<span class="dp-dim">Off. </span>`}${cl}</div></div></div>`;
  }
  const saveBtn = (id, label, dirty) => `<div class="dp-act"><button type="button" class="dp-pri" data-save="${id}" ${dirty && !S.busy[id] ? "" : "disabled"}>${S.busy[id] ? "Saving…" : label}</button><span class="dp-msg ${S.err[id] ? "bad" : ""}" role="status" aria-live="polite">${esc(S.err[id] || S.msg[id] || (dirty ? "Not saved yet" : ""))}</span></div>`;
  const card = (id, title, lead, body) => `<section class="dp-card" id="dp-${id}" data-card="${id}"><h2>${title}</h2><p class="dp-lead">${lead}</p>${body}</section>`;
  const dirtyOf = k => JSON.stringify(S.draft[k]) !== JSON.stringify(S.job.rules[k === "classes" ? "excluded_classes" : k]);

  function rulesCards() {
    const j = S.job, t = j.counts.total, d = S.draft;
    const pipe = j.pipeline;
    const sync = pipe.reads === "this setting" ? "" : pipe.in_sync ? `<p class="dp-note ok">The job pipeline reads its job rules and it matches these switches.</p>`
      : pipe.in_sync === false ? `<p class="dp-note warn">The job pipeline still reads its job rules, which differs from this page for: ${esc((pipe.differs || []).map(x => TITLE[x] || x).join(", "))}. Saving here does not change what it applies to until the file is updated (your agent can do that).</p>` : `<p class="dp-note warn">unknown: its job rules could not be read, so this page cannot say whether the pipeline matches it.</p>`;
    const always = j.always_on.map(a => `<li><b>${esc(a.label)}</b> <span>${esc(a.does)}</span></li>`).join("");
    const jobs = card("rules", "Jobs I look for", t ? `Eagle Eye checked <b>${n(t)}</b> job posts on hand. Switch a rule on, set its words, and save. The numbers show what it would do.` : `No job posts yet. Rules apply as soon as jobs arrive.`,
      `<ul class="dp-always">${always}</ul>${ORDER.map(filterRow).join("")}${sync}${saveBtn("filters", "Save these rules", dirtyOf("filters"))}`);
    const cls = card("classes", "Companies I skip", `Everything else is allowed. Each switch skips one kind of company; the number is how many jobs on hand it would remove.`,
      `${Object.entries(j.text.classes).map(([k, c]) => `<div class="dp-rule"><div class="dp-rh">${sw(d.classes.includes(k), `data-cls="${k}"`, c.label)}<div><b>${esc(c.label)}</b><p>${esc(c.does)}</p></div></div><div class="dp-count dp-pad">Would skip <b>${n(j.counts.classes[k])}</b> of ${n(t)} jobs on hand${/clearance/i.test(c.label) ? "" : ""} <span class="dp-dim">(matched by company name${k !== "big_tech" ? " and posting text" : ""})</span></div></div>`).join("")}${saveBtn("classes", "Save", dirtyOf("classes"))}`);
    const mg = card("gate", "Ask a model about unclear jobs", `Optional, and off unless you turn it on. Every decision above is made by the rules, never by a model. When this is on, a model is asked only about jobs the rules cannot settle, and its answer is shown as a suggestion for you to review, never as a pass or fail.`,
      `<div class="dp-rule"><div class="dp-rh">${sw(S.draft.gate, 'data-gate', "Ask a model about unclear jobs")}<div><b>${S.draft.gate ? "On" : "Off (default)"}</b><p>${S.job.pipeline.reads === "this setting" ? "Applies to your workspace." : "Saved here. The job pipeline still uses its built-in model question for remote, place and clearance until it is switched to these rules."}</p></div></div></div>${saveBtn("gate", "Save", S.draft.gate !== S.job.model_gate.enabled)}`);
    return jobs + cls + mg;
  }

  function profileCard() {
    const p = S.prof, j = S.job, row = (k, label, sug) => `<div class="dp-prow"><b>${label}</b><div class="dp-chips">${p[k].map((v, i) => chip(v, "p:" + k, i)).join("")}<input class="dp-in" data-dchip-in="p:${k}" placeholder="${p[k].length ? "Add another" : "Type, press Enter"}" aria-label="Add to ${label}"></div>
      <div class="dp-sug">${(j.suggest[sug] || []).filter(w => !p[k].some(x => x.toLowerCase() === w.toLowerCase())).slice(0, 8).map(w => `<button type="button" data-dchip-add="p:${k}" data-w="${esc(w)}">+ ${esc(w)}</button>`).join("")}</div></div>`;
    const dirty = JSON.stringify([p.roles, p.locations]) !== JSON.stringify([j.profile.roles, j.profile.locations]);
    const src = j.profile.source ? `Filled from your ${j.profile.source === "resume" ? "resume" : "own entries"}.` : `unknown: no roles or places yet. Tried: your saved profile${j.resume ? "" : " and a linked resume (none linked)"}.`;
    return card("profile", "Roles and places I want", `These steer which jobs are scored as a good fit for you. ${src}`, row("roles", "Roles", "roles") + row("locations", "Places", "locations") + saveBtn("profile", "Save", dirty));
  }

  function resumeCard() {
    const r = S.job.resume, f = r?.found || {};
    const info = !r ? "" : r.state === "ok" ? `<div class="dp-file"><b>${esc(r.name || "Your resume")}</b><span>Last read ${esc(ago(r.read_at))} · ${n(r.chars)} characters read</span>${f.roles?.length || f.skills?.length ? `<div class="dp-chips ro">${[...(f.roles || []), ...(f.skills || []).slice(0, 8)].map(v => `<span class="dp-chip">${esc(v)}</span>`).join("")}</div>` : `<span class="dp-dim">No roles or skills found in the text.</span>`}<a href="${esc(r.link)}" target="_blank" rel="noopener">Open in Google Drive</a></div>`
      : `<div class="dp-file bad"><b>Could not read it</b><span>${esc(r.why || "unknown")}</span><span class="dp-dim">Tried: ${esc(r.source_tried)} · ${esc(ago(r.read_at))}</span></div>`;
    return card("resume", "My resume", "Link your resume from Google Drive. Eagle Eye reads it to pick your roles and skills. It is read from the link only; nothing is copied into Drive.",
      `${info}<label class="dp-field"><span>Google Drive link</span><input class="dp-text" data-resume-link placeholder="https://drive.google.com/file/d/…" value="${esc(r?.link || "")}"></label>
      <p class="dp-dim">In Drive: Share, then General access, then Anyone with the link (Viewer). A PDF or a Google Doc works.</p>
      <div class="dp-act"><button type="button" class="dp-pri" data-resume-read ${S.busy.resume ? "disabled" : ""}>${S.busy.resume ? "Reading…" : r ? "Read it again" : "Read my resume"}</button>${r ? `<button type="button" class="dp-sec" data-resume-unlink>Remove link</button>` : ""}<span class="dp-msg ${S.err.resume ? "bad" : ""}" role="status" aria-live="polite">${esc(S.err.resume || S.msg.resume || "")}</span></div>`);
  }

  const copyAsk = (txt, el) => { const done = () => { el.textContent = "Copied. Paste it to your agent."; setTimeout(() => { el.textContent = "Ask my agent to change this"; }, 2500); };
    (navigator.clipboard?.writeText(txt) ?? Promise.reject()).then(done, () => { const t = document.createElement("textarea"); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); done(); } catch (e) { el.textContent = "Copy failed: select the sentence above"; } t.remove(); }); };

  // the owner 12-16 (Feature #16384): the user edits a fact right in the table (click the value, type, Enter or Save; Escape cancels) and it takes effect; the agent path stays (the button copies a ready sentence).
  // An edit goes to POST /api/workspace/application-facts, where the salary and location guard checks it first: a value it refuses shows its reason here and is never saved.
  const fval = x => x.v == null ? `<i class="dp-unk">unknown</i>` : esc(x.v);
  function factCell(x) {
    const F = S.fedit, ed = x.edit;
    if (!x.key) return fval(x);
    if (F && F.key === x.key && ed.kind !== "list") {
      return `<div class="dp-fe"><input class="dp-in" data-fin="${x.key}" value="${esc(F.value)}" aria-label="${esc(x.k)}" ${F.busy ? "disabled" : ""} autocomplete="off"><div class="dp-act"><button type="button" class="dp-pri" data-fsave ${F.busy ? "disabled" : ""}>${F.busy ? "Checking…" : "Save"}</button><button type="button" class="dp-sec" data-fcancel>Cancel</button></div>${F.err ? `<p class="dp-msg bad" role="alert">Not saved: ${esc(F.err)}</p>` : ""}</div>`;
    }
    const open = ed.kind === "list" ? `<button type="button" class="dp-val" data-fedit="${x.key}" aria-label="Edit ${esc(x.k)}">${fval(x)} <span class="dp-pen">Edit list</span></button>` : `<button type="button" class="dp-val" data-fedit="${x.key}" aria-label="Edit ${esc(x.k)}: ${esc(x.v ?? "unknown")}">${fval(x)} <span class="dp-pen">Edit</span></button>`;
    return open + (ed.edited ? ` <button type="button" class="dp-link" data-frevert="${x.key}">Use the file value</button>` : "");
  }
  function listDialog() {
    const F = S.fedit; if (!F || F.kind !== "list") return "";
    return `<dialog class="dp-dlg" data-fdlg aria-labelledby="dp-dlg-t"><h3 id="dp-dlg-t">Phrases never said to an employer</h3><p class="dp-lead">The phrases already in the file stay and stay hidden. Add yours below, one per line. They are never written in an application.</p>
      <textarea class="dp-in" data-flist rows="7" aria-label="Phrases to add, one per line" ${F.busy ? "disabled" : ""}>${esc(F.value)}</textarea>${F.err ? `<p class="dp-msg bad" role="alert">Not saved: ${esc(F.err)}</p>` : ""}
      <div class="dp-act"><button type="button" class="dp-pri" data-fsave ${F.busy ? "disabled" : ""}>${F.busy ? "Checking…" : "Save"}</button><button type="button" class="dp-sec" data-fcancel>Cancel</button></div></dialog>`;
  }
  function factsCard() {
    const P = S.page; if (!P) return card("facts", "What Eagle Eye says about me when it applies", "Loading…", "");
    if (P.error) return card("facts", "What Eagle Eye says about me when it applies", "", `<p class="dp-unk">${esc(P.error)}</p>`);
    const rows = P.facts.map(x => `<tr><th scope="row">${esc(x.k)}</th><td>${factCell(x)}</td><td class="dp-src">${x.v == null ? esc(plainSrc(x.tried && /^could not read/.test(x.tried) ? x.tried : "Tried: " + (x.tried || x.source))) : esc(plainSrc(x.source))}</td></tr>`).join("");
    return card("facts", "What Eagle Eye says about me when it applies", "These are the facts the agent uses on every application form, and where each one comes from. Click a value to change it, then Enter or Save (Escape cancels). Or ask your agent to change it.",
      `<table class="dp-tbl"><thead><tr><th>Fact</th><th>Value</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table>${listDialog()}${ask("Change a fact: ", "Open resume/owner/application_facts.py and the Data page facts and change this fact for me: <say which fact and the new value>. Use the Data page's own save so the salary and location check runs, and tell me when it is live.", "facts")}`);
  }
  const ask = (pre, sentence, id) => `<div class="dp-askbox"><p class="dp-sent" data-sent="${id}">${esc(sentence)}</p><button type="button" class="dp-pri" data-ask="${id}">Ask my agent to change this</button></div>`;

  // FUNNEL (#16523): applied -> campaign sent -> replied -> interview, companies counted from the real rows (funnel.py), bar = share of the Applied step
  function funnelCard() {
    const F = S.page && S.page.funnel; if (!F) return "";
    const top = Math.max(1, ...F.steps.map(x => x.all));
    const rows = F.steps.map(x => `<tr><th scope="row">${esc(x.label)}</th><td>${n(x.all)}</td><td>${n(x.d7)}</td><td><span class="dp-fbar" style="display:block;height:8px;border-radius:4px;background:var(--ds-gray-700);width:${Math.max(2, Math.round(100 * x.all / top))}%"></span></td></tr>`).join("");
    return card("funnel", "Funnel: applied, campaign, replied, interview", "Companies, counted from the real rows: an application with a submit receipt, a campaign email sent, a reply from the company, an interview or screen booked. A reply found in the campaign mailboxes lands here within minutes.",
      `<table class="dp-tbl"><thead><tr><th>Step</th><th>All time</th><th>Last 7 days</th><th></th></tr></thead><tbody>${rows}</tbody></table>`);
  }

  function filesCard() {
    const P = S.page; if (!P) return advanced("Loading…");
    if (P.error) return advanced(`<p class="dp-unk">${esc(P.error)}</p>`);
    return advanced("Each file below drives part of Eagle Eye. Read it here; to change one, copy the ready sentence to your agent.", P.files.map(f => {
      const lines = (f.content || "").split("\n"), long = lines.length > 14;
      return `<article class="dp-fcard" data-file="${esc(f.id)}"><header><h3>${esc(f.title)}</h3></header><p>${esc(f.plain)}</p>
        ${f.content ? `<pre class="dp-pre ${long ? "clip" : ""}" tabindex="0">${esc(f.content)}</pre>${long ? `<button type="button" class="dp-sec" data-more>Show all ${lines.length} lines</button>` : ""}` : `<p class="dp-unk">${esc(plainSrc(f.tried) || "could not read it: nothing found in it")}</p>`}
        <details class="dp-edit"><summary class="dp-sec">Edit</summary>${ask("", f.ask, "f-" + f.id)}</details></article>`;
    }).join(""));
  }
  // 12-17 (the owner): the SalesBlaster dashboard one click from Data, same tab, owner only
  const toolsCard = () => card("tools", "Connected tools", "Where Eagle Eye's outreach is sent from.", `<p class="dp-lead"><a class="dp-sec" data-sb-open href="https://app.salesblaster.ai/utopia-models/campaigns" rel="noopener">Open SalesBlaster ↗</a></p>`);
  // one click away, closed by default: no raw file text on the page until it is opened (the owner 12-16)
  function advanced(plain, body = "") { return `<section class="dp-card dp-adv" id="dp-files"><details data-adv ${S.advOpen ? "open" : ""}><summary><h2>Advanced: files</h2><span class="dp-lead">The files behind Eagle Eye. Closed unless you open it.</span></summary>${body ? `<p class="dp-lead">${plain}</p>${body}` : plain}</details></section>`; }

  const nav = () => `<nav class="dp-nav" aria-label="On this page">${[["rules", "Jobs I look for"], ["classes", "Companies I skip"], ["gate", "Model for unclear jobs"], ["resume", "My resume"], ...(E_OWNER() ? [["funnel", "Funnel"], ["facts", "What I say when applying"], ["tools", "Connected tools"]] : []), ["files", "Advanced: files"]].map(([i, l]) => `<a href="#dp-${i}" data-jump="${i}">${l}</a>`).join("")}</nav>`;
  const E_OWNER = () => (typeof EE_OWNER !== "undefined" ? EE_OWNER : true);

  function paint() {
    const r = document.querySelector("[data-data-root]"); if (!r) return;
    if (S.fatal) { r.innerHTML = `<div class="dp-card"><h2>Data</h2><p class="dp-unk">unknown: the rules could not be read (${esc(S.fatal)}). Tried: GET /api/workspace/job-rules.</p></div>`; return; }
    if (!S.job) { r.innerHTML = `<div class="dp-card"><h2>Data</h2><p class="dp-lead">Loading your rules…</p></div>`; return; }
    const keep = r.querySelector("input:focus")?.dataset, pos = scrollY;
    r.innerHTML = `<div class="dp-head"><h1>Data</h1><p>Everything Eagle Eye uses to find and apply to jobs for you, in plain words. Counts come from the ${n(S.job.counts.total)} job posts on hand now.</p></div><div class="dp-grid">${nav()}<div class="dp-main">${rulesCards()}${resumeCard()}${E_OWNER() ? funnelCard() + factsCard() + toolsCard() : ""}${filesCard()}</div></div>`;
    scrollTo(0, pos);
    const dlg = r.querySelector("[data-fdlg]"); if (dlg && !dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); } r.querySelector("[data-flist]")?.focus(); }
    else if (S.fedit && S.fedit.kind !== "list" && !S.fedit.busy) { const i = r.querySelector("[data-fin]"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
    if (keep && (keep.dchipIn)) r.querySelector(`[data-dchip-in="${keep.dchipIn}"]`)?.focus();
  }
  const reset = () => { S.draft = { filters: structuredClone(S.job.rules.filters), classes: [...S.job.rules.excluded_classes], gate: !!S.job.model_gate?.enabled }; S.prof = { roles: [...S.job.profile.roles], locations: [...S.job.profile.locations] }; };
  async function load() {
    try { S.job = await jget("/api/workspace/job-rules"); S.fatal = null; reset(); } catch (e) { S.fatal = String(e.message || e); }
    paint();
    if (E_OWNER() && !S.page) { try { S.page = await jget("/api/data/page"); } catch (e) { S.page = { facts: [], files: [], error: `could not read /api/data/page: ${e.message || e}` }; } paint(); }
  }
  function preview() {   // the counts for the rules on screen, before saving (Gmail filters: preview what matches)
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { const d = await jpost("/api/workspace/job-rules/preview", { filters: S.draft.filters, excluded_classes: S.draft.classes }); S.job.counts = d.counts; paint(); } catch (e) { /* the saved counts stay */ }
    }, 450);
  }
  const listOf = key => key.startsWith("p:") ? S.prof[key.slice(2)] : S.draft.filters[key].any_of;
  const addWord = (key, w) => { w = String(w).replace(/\s+/g, " ").trim(); if (!w || w.length > 60) return; const l = listOf(key); if (!l.some(x => x.toLowerCase() === w.toLowerCase())) l.push(w); S.msg = {}; paint(); if (!key.startsWith("p:")) preview(); };
  async function save(id) {
    S.busy[id] = true; S.err[id] = ""; S.msg[id] = ""; paint();
    try {
      const body = id === "filters" ? { filters: S.draft.filters } : id === "classes" ? { excluded_classes: S.draft.classes } : id === "gate" ? { model_gate: { enabled: S.draft.gate } } : { profile: S.prof };
      S.job = await jpost("/api/workspace/job-rules", body); reset(); S.msg[id] = "Saved";
    } catch (e) { S.err[id] = "Not saved: " + (e.message || e); }
    S.busy[id] = false; paint();
  }
  async function resume(unlink) {
    const link = document.querySelector("[data-resume-link]")?.value || "";
    S.busy.resume = true; S.err.resume = ""; S.msg.resume = ""; paint();
    try { await jpost("/api/workspace/job-rules/resume", unlink ? { unlink: true } : { link }); S.job = await jget("/api/workspace/job-rules"); reset(); S.msg.resume = unlink ? "Link removed" : ""; }
    catch (e) { S.err.resume = String(e.message || e); }
    S.busy.resume = false; paint();
  }

  const listText = l => (l || []).join("\n");
  function openEdit(key) {
    const x = S.page.facts.find(f => f.key === key); if (!x) return;
    S.fedit = { key, kind: x.edit.kind, value: x.edit.kind === "list" ? listText(x.edit.list) : String(x.edit.value ?? ""), err: "", busy: false }; paint();
  }
  async function saveFact(revert) {
    const F = S.fedit; if (!F) return;
    const raw = document.querySelector("[data-flist], [data-fin]")?.value ?? F.value;
    const value = revert ? null : F.kind === "list" ? raw.split("\n").map(t => t.trim()).filter(Boolean) : raw.trim();
    F.value = raw; F.busy = true; F.err = ""; paint();
    try { await jpost("/api/workspace/application-facts", { key: F.key, value }); S.fedit = null; S.page = await jget("/api/data/page"); }
    catch (e) { if (S.fedit) { S.fedit.err = String(e.message || e); } }
    if (S.fedit) S.fedit.busy = false; paint();
  }
  async function revertFact(key) { S.fedit = { key, kind: "text", value: "", err: "", busy: false }; await saveFact(true); S.fedit = null; paint(); }

  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    document.addEventListener("click", e => {
      const t = e.target, root = t.closest("[data-data-root]"); if (!root) return;
      let b;
      if ((b = t.closest("[data-sw]"))) { const f = S.draft.filters[b.dataset.sw]; f.enabled = !f.enabled; S.msg = {}; paint(); preview(); }
      else if (t.closest("[data-gate]")) { S.draft.gate = !S.draft.gate; S.msg = {}; paint(); }
      else if ((b = t.closest("[data-cls]"))) { const k = b.dataset.cls, l = S.draft.classes; S.draft.classes = l.includes(k) ? l.filter(x => x !== k) : [...l, k]; S.msg = {}; paint(); preview(); }
      else if ((b = t.closest("[data-dchip-del]"))) { listOf(b.dataset.dchipDel).splice(+b.dataset.i, 1); S.msg = {}; paint(); if (!b.dataset.dchipDel.startsWith("p:")) preview(); }
      else if ((b = t.closest("[data-dchip-add]"))) addWord(b.dataset.dchipAdd, b.dataset.w);
      else if ((b = t.closest("[data-save]"))) save(b.dataset.save);
      else if (t.closest("[data-resume-read]")) resume(false);
      else if (t.closest("[data-resume-unlink]")) resume(true);
      else if ((b = t.closest("[data-fedit]"))) openEdit(b.dataset.fedit);
      else if (t.closest("[data-fsave]")) saveFact(false);
      else if (t.closest("[data-fcancel]")) { S.fedit = null; paint(); }
      else if ((b = t.closest("[data-frevert]"))) revertFact(b.dataset.frevert);
      else if ((b = t.closest("[data-ask]"))) copyAsk(root.querySelector(`[data-sent="${b.dataset.ask}"]`).textContent, b);
      else if ((b = t.closest("[data-more]"))) { const pre = b.previousElementSibling; pre.classList.toggle("clip"); b.textContent = pre.classList.contains("clip") ? "Show all lines" : "Show fewer lines"; }
      else if ((b = t.closest("[data-jump]"))) { e.preventDefault(); document.getElementById("dp-" + b.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    document.addEventListener("keydown", e => {
      const fi = e.target.closest?.("[data-fin]"); if (fi) { if (e.key === "Enter") { e.preventDefault(); saveFact(false); } else if (e.key === "Escape") { S.fedit = null; paint(); } return; } const i = e.target.closest?.("[data-dchip-in]"); if (!i || !(e.key === "Enter" || e.key === ",")) return; e.preventDefault(); addWord(i.dataset.dchipIn, i.value); });
    document.addEventListener("cancel", e => { if (e.target.closest?.("[data-fdlg]")) { e.preventDefault(); S.fedit = null; paint(); } }, true);
    document.addEventListener("toggle", e => { if (e.target.matches?.("[data-adv]")) S.advOpen = e.target.open; }, true);
    document.addEventListener("change", e => { const i = e.target.closest?.("[data-num]"); if (!i) return; const f = S.draft.filters[i.dataset.num], v = Math.max(0, Math.round(Number(i.value) || 0)); if (i.dataset.num === "salary_floor") f.usd_per_year = v; else f.max_people = Math.max(1, v); S.msg = {}; paint(); preview(); });
  }

  // WHY THIS LEAD: on a lead page, each rule with pass / fail / unknown, the intake's own note and the company facts with their source
  const dur = s => s == null ? null : s < 120 ? n(s) + " seconds" : s < 7200 ? n(Math.round(s / 60)) + " minutes" : n(Math.round(s / 3600)) + " hours";
  const timing = t => { const row = (k, v, src) => `<tr><th scope="row">${k}</th><td>${v == null ? `<i class="dp-unk">unknown</i>` : esc(v)}</td><td class="dp-src">${v == null ? "Tried: " + esc(src) : ""}</td></tr>`, at = x => x ? E().exact ? E().exact(x) : x : null;
    return `<h4 class="dp-h4">How fast</h4><table class="dp-tbl"><tbody>${row("Posted", at(t.posted_at), "posting time on the board")}${row("Found by Eagle Eye", at(t.found_at), "lead row")}${row("Applied", t.applied_at ? at(t.applied_at) : t.applied_state ? "Not applied: " + t.applied_state : null, "application record")}${row("Found to applied", dur(t.found_to_applied_s), "found and applied times")}${row("Posted to applied", dur(t.posted_to_applied_s), "posted and applied times")}${row("Why it was applied to", t.why_applied, "application record")}</tbody></table>`; };
  async function why(r, host) {
    if (!host || !r?.id) return;
    try {
      const d = await jget("/api/workspace/job-rules/why?lead=" + encodeURIComponent(r.id)), mark = { pass: "Passed", fail: "Failed", unknown: "Can't tell" };
      const rule = c => `<li class="dp-w ${c.state}"><b>${esc(c.label)}${c.enabled ? "" : ` <em>off</em>`}</b><span class="dp-st">${mark[c.state]}</span><span>${esc(c.detail)}</span><span class="dp-src">${esc(plainSrc(c.source))}</span></li>`;
      host.innerHTML = `<p class="dp-verdict ${d.verdict.ok ? "ok" : "warn"}">${esc(d.verdict.text)}</p><p class="dp-dim">${esc(d.intake_source)}${d.intake ? ": " + esc(d.intake) : ""}</p><ul class="dp-wl">${d.checks.map(rule).join("")}</ul>
        ${timing(d.timing)}<h4 class="dp-h4">About the company</h4><table class="dp-tbl"><tbody>${d.facts.map(x => `<tr><th scope="row">${esc(x.k)}</th><td>${x.v == null ? `<i class="dp-unk">unknown</i>` : esc(x.v)}</td><td class="dp-src">${x.v == null ? "Tried: " + esc(plainSrc(x.source)) : esc(plainSrc(x.source))}</td></tr>`).join("")}</tbody></table>
        <p><a href="#settings" data-open-data>Change these rules</a></p>`;
    } catch (e) { host.innerHTML = `<p class="dp-unk">unknown: ${esc(e.message || e)}. Tried: GET /api/workspace/job-rules/why.</p>`; }
  }
  const whyCard = (r, card) => card("why", "log", "Why Eagle Eye kept this lead", null, `<div data-why-host data-lead="${esc(r.id)}"><span class="dp-dim">Checking the rules…</span></div>`);
  const mountWhy = r => setTimeout(() => why(r, document.querySelector("[data-why-host]")), 0);

  // the Data button next to Filter (and the 'Change these rules' link) open the Data page from the first paint: wired here, not in wire() which only runs once the page is open
  document.addEventListener("click", e => { const b = e.target.closest("[data-open-data]"); if (b) { e.preventDefault(); document.querySelector('[data-tab="settings"]')?.click(); } });
  window.EEData = { page: () => { wire(); setTimeout(load, 0); return `<div data-data-root class="dp"></div>`; }, whyCard, mountWhy, S };
})();
