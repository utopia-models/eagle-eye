// Eagle Eye web app: sign-in, first-run onboarding, Leads, Settings. One small client over the same API the phone app uses (fleet#8893).
const $app = document.getElementById("app");
const LOGO = '<svg viewBox="0 0 512 512" aria-hidden="true"><path d="M96 280c40-84 104-128 160-128s120 44 160 128c-40 84-104 128-160 128S136 364 96 280z" fill="none" stroke="currentColor" stroke-width="36" stroke-linejoin="round"/><circle cx="256" cy="280" r="58" fill="currentColor"/></svg>';
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = async (path, opt = {}) => {
  const r = await fetch(path, { credentials: "same-origin", ...opt, headers: { ...(opt.body && typeof opt.body === "string" ? { "content-type": "application/json" } : {}), ...opt.headers } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, body: j });
  return j;
};
// ?plan=pro|pro_yearly (pricing page, Learning Hub Module 1): sign in, then straight to Stripe Checkout from Settings (fleet#16369)
const WANT_PLAN = ["pro", "pro_yearly"].includes(new URLSearchParams(location.search).get("plan")) ? new URLSearchParams(location.search).get("plan") : null;
let S = null, view = WANT_PLAN ? "settings" : (new URLSearchParams(location.search).get("view") || "leads"), filter = "", offset = 0;

async function boot() {
  try { S = await api("/api/app/state"); } catch (e) { S = null; }
  if (!S || !S.email) return signin();
  if (new URLSearchParams(location.search).get("mobile") === "1") {   // the phone app opened this page: hand a one-time token back to it
    try { const t = await api("/api/auth/one-time-token/generate"); location.href = "eagleeye://auth?token=" + encodeURIComponent(t.token); return void ($app.innerHTML = '<main class="signin"><p>Signed in. Returning to the Eagle Eye app...</p></main>'); } catch (e) { /* fall through to the web app */ }
  }
  if (!S.onboarded) return onboarding();
  shell();
}
async function signin(msg = "") {
  // which doors this deployment has (a self-host with EAGLE_LOCAL_SIGNIN=1: email + password only; the hosted app: Google + emailed link)
  const o = await api("/api/app/signin-options").catch(() => ({ password: false, google: true, magicLink: true }));
  const pw = o.password ? `<form id="p"><label for="pe" class="sr" style="position:absolute;left:-9999px">Email</label><input id="pe" type="email" placeholder="you@example.com" autocomplete="username" required>
  <label for="pp" class="sr" style="position:absolute;left:-9999px">Password</label><input id="pp" type="password" placeholder="Password" autocomplete="current-password" required style="margin-top:8px">
  <button class="btn primary block" style="margin-top:8px">Sign in</button></form>` : "";
  const g = o.google ? `<button class="btn primary block" id="g">Continue with Google</button>` : "";
  const ml = o.magicLink ? `${g || pw ? '<div class="or">or get a sign-in link by email</div>' : ""}<form id="f"><label for="em" class="sr" style="position:absolute;left:-9999px">Email</label><input id="em" type="email" placeholder="you@example.com" autocomplete="email" required>
  <button class="btn block" style="margin-top:8px">Email me a link</button></form>` : "";
  $app.innerHTML = `<main class="signin"><div class="logo">${LOGO} Eagle Eye</div><p class="sub">Leads that fit you, from public sources. Sign in to start.</p>
  ${pw}${g}${ml}<div class="msg" id="m">${esc(msg)}</div>
  <p class="sub" style="font-size:13px">By continuing you agree to the <a href="https://eagleeye.sh/terms">Terms</a> and <a href="https://eagleeye.sh/privacy">Privacy Policy</a> (drafts).</p></main>`;
  const m = document.getElementById("m");
  if (o.password) document.getElementById("p").onsubmit = async ev => {
    ev.preventDefault(); m.className = "msg"; m.textContent = "Signing in...";
    try { await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email: document.getElementById("pe").value, password: document.getElementById("pp").value }) }); if (o.selfHostUi) location.href = "/"; else boot(); }
    catch (e) { m.className = "msg err"; m.textContent = e.status === 401 ? "Wrong email or password." : e.message; }
  };
  if (o.google) document.getElementById("g").onclick = async () => {
    try { const r = await api("/api/auth/sign-in/social", { method: "POST", body: JSON.stringify({ provider: "google", callbackURL: location.pathname + location.search }) }); location.href = r.url; }
    catch (e) { m.className = "msg err"; m.textContent = "Google sign-in is not available: " + e.message; }
  };
  if (o.magicLink) document.getElementById("f").onsubmit = async ev => {
    ev.preventDefault(); m.className = "msg"; m.textContent = "Sending...";
    try { await api("/api/auth/sign-in/magic-link", { method: "POST", body: JSON.stringify({ email: document.getElementById("em").value, callbackURL: location.pathname + location.search }) }); m.className = "msg ok"; m.textContent = "Check your email for the link (valid 15 minutes)."; }
    catch (e) { m.className = "msg err"; m.textContent = e.message; }
  };
}
function shell() {
  const trial = S.plan.trial ? `Pro trial, ends ${new Date(S.plan.trialEndsAt).toLocaleDateString()}` : S.plan.plan === "pro" ? "Pro" : "Free";
  $app.innerHTML = `<header class="bar"><span class="logo">${LOGO} Eagle Eye</span><nav aria-label="Main"><button data-v="leads">Leads</button><button data-v="accounts">Accounts</button><button data-v="settings">Settings</button></nav><span class="spacer"></span><span class="pill">${esc(trial)}</span></header><main id="main"></main>`;
  document.querySelectorAll("nav button").forEach(b => { b.onclick = () => { view = b.dataset.v; history.replaceState(null, "", "/?view=" + view); shell(); }; if (b.dataset.v === view) b.setAttribute("aria-current", "page"); });
  view === "settings" ? settings() : view === "accounts" ? accounts() : leads();
}
// Accounts (Connect Google 12-19, fleet#17292): the people you are in a conversation with; a reply Connect Google brings in shows here with what they said
async function accounts() {
  const el = document.getElementById("main");
  el.innerHTML = `<h1>Accounts</h1><p class="sub" id="acnt"></p><div id="alist">Loading...</div>`;
  let d;
  try { d = await api("/api/accounts"); } catch (e) { return void (document.getElementById("alist").innerHTML = `<div class="msg err">${esc(e.message)}</div>`); }
  const rows = d.rows || [];
  document.getElementById("acnt").textContent = `${rows.length} ${rows.length === 1 ? "person" : "people"}`;
  if (!rows.length) { document.getElementById("alist").innerHTML = `<div class="card empty"><h2>No replies yet</h2><p class="sub">When a lead writes back, they show up here with what they said. Connect Google in Settings to bring in email replies.</p><button class="btn" id="ags">Open Settings</button></div>`;
    document.getElementById("ags").onclick = () => { view = "settings"; history.replaceState(null, "", "/?view=settings"); shell(); }; return; }
  const when = t => t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const ch = { email: "Email", linkedin: "LinkedIn", upwork: "Upwork", sms: "SMS" };
  document.getElementById("alist").innerHTML = `<table><thead><tr><th>Person</th><th>Last said</th><th>When</th><th>Next</th></tr></thead><tbody>` + rows.map(r => `<tr>
    <td data-l="Person"><b>${esc(r.name)}</b>${r.company ? `<br><span class="sub">${esc(r.company)}</span>` : ""}</td>
    <td data-l="Last said">${r.last?.said ? esc(String(r.last.said).slice(0, 240)) : '<span class="sub">-</span>'}${r.last?.channel ? `<br><span class="sub">${esc(ch[r.last.channel] || r.last.channel)}</span>` : ""}</td>
    <td data-l="When">${esc(when(r.last?.at))}</td>
    <td data-l="Next">${esc(r.next?.what || "")}</td></tr>`).join("") + `</tbody></table>`;
}
async function leads() {
  const el = document.getElementById("main");
  el.innerHTML = `<h1>Leads</h1><p class="sub" id="cnt"></p><div class="chips" id="chips"></div><div id="list">Loading...</div>`;
  const chips = [["", "All"], ...S.leadTypes.map(k => [k, S.types.find(t => t.key === k)?.label || k])];
  document.getElementById("chips").innerHTML = chips.map(([k, l]) => `<button class="chip" data-k="${esc(k)}" aria-pressed="${filter === k}">${esc(l)}</button>`).join("") + `<button class="btn" id="rf" style="margin-left:auto">Refresh leads</button>`;
  document.querySelectorAll(".chip").forEach(b => b.onclick = () => { filter = b.dataset.k; offset = 0; leads(); });
  document.getElementById("rf").onclick = async e => { e.target.disabled = true; e.target.textContent = "Looking..."; await api("/api/onboarding/refresh", { method: "POST" }).catch(() => {}); leads(); };
  let d;
  try { d = await api(`/api/app/leads?type=${encodeURIComponent(filter)}&limit=50&offset=${offset}`); } catch (e) { return void (document.getElementById("list").innerHTML = `<div class="msg err">${esc(e.message)}</div>`); }
  document.getElementById("cnt").textContent = `${d.total.toLocaleString()} lead${d.total === 1 ? "" : "s"}`;
  if (!d.rows.length) {
    document.getElementById("list").innerHTML = `<div class="card empty"><h2>No leads yet</h2><p class="sub">New postings that fit your profile show up here within minutes. You can also have Utopia build you a custom lead system.</p>
      <a class="btn primary" href="${esc(S.call.empty)}" target="_blank" rel="noopener">Book a call with Utopia</a></div>`; return;
  }
  document.getElementById("list").innerHTML = `<table><thead><tr><th>Company and role</th><th>Type</th><th>Fit</th><th>Posted</th><th></th></tr></thead><tbody>` + d.rows.map(r => `<tr>
    <td><div class="lead-title">${esc(r.target)}</div><div class="lead-sub">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.signal)}</a>` : esc(r.signal)}${r.loc ? " · " + esc(r.loc) : ""}${r.comp ? " · " + esc(r.comp) : ""}</div>${r.reason ? `<div class="lead-sub">${esc(r.reason)}</div>` : ""}<div class="draft" id="d-${r.id}" hidden></div></td>
    <td data-l="Type">${esc(r.type)}</td><td class="fit" data-l="Fit (0-100)">${r.fit ?? ""}</td><td data-l="Posted">${new Date(r.signal_at).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"})}</td><td><button class="btn" data-d="${r.id}">AI draft</button></td></tr>`).join("") + `</tbody></table>`
    + `<div class="row" style="margin-top:12px">${offset > 0 ? '<button class="btn" id="pv">Newer</button>' : ""}${offset + 50 < d.total ? '<button class="btn" id="nx">Older</button>' : ""}</div>`;
  document.getElementById("pv")?.addEventListener("click", () => { offset = Math.max(0, offset - 50); leads(); });
  document.getElementById("nx")?.addEventListener("click", () => { offset += 50; leads(); });
  document.querySelectorAll("[data-d]").forEach(b => b.onclick = async () => {
    const box = document.getElementById("d-" + b.dataset.d); box.hidden = false; box.textContent = "Drafting...";
    try { const r = await api("/api/ai/draft", { method: "POST", body: JSON.stringify({ leadId: b.dataset.d }) }); box.textContent = r.draft + `\n\n(written with your model key; review before you send)`; }
    catch (e) { box.innerHTML = `${esc(e.message)} <a href="/?view=settings" data-go="settings">Open Settings</a>`; box.querySelector("a").onclick = ev => { ev.preventDefault(); view = "settings"; shell(); }; }
  });
}
function onboarding() {
  $app.innerHTML = `<header class="bar"><span class="logo">${LOGO} Eagle Eye</span><span class="spacer"></span><span class="pill">${esc(S.email)}</span></header><main>
  <h1>Set up your leads</h1><p class="sub">Pick what to find and tell us who you are. Real leads from public sources appear in a few minutes.</p>
  <h2>1. Lead types</h2><div class="types">
   <label class="type"><input type="checkbox" name="t" value="cold_apps" checked><div><b>Jobs</b><span>Open roles that fit you, from public job boards and company career pages.</span></div></label>
   <label class="type"><input type="checkbox" name="t" value="founder"><div><b>Startups hiring</b><span>Companies with an open role, from Hacker News and public company boards.</span></div></label>
   <label class="type"><input type="checkbox" name="t" value="upwork"><div><b>Upwork alerts</b><span>Forward your own Upwork alert emails; you review and send each proposal yourself. No login, no automation.</span></div></label></div>
  <h2>2. About you</h2><label for="rf">Upload a resume (PDF, text or Markdown)</label><input id="rf" type="file" accept=".pdf,.txt,.md,text/plain,application/pdf">
  <label for="rt">...or paste your resume, or describe the service you offer</label><textarea id="rt" placeholder="Senior backend engineer, Python and Postgres, 8 years..."></textarea>
  <label for="ro">Roles to look for (optional, comma separated)</label><input id="ro" type="text" placeholder="backend engineer, data engineer">
  <label class="type" style="margin-top:12px"><input type="checkbox" id="rm"><div><b>Remote only</b></div></label>
  <div class="msg" id="m"></div><button class="btn primary block" id="go" style="margin-top:12px">Find my leads</button></main>`;
  const m = document.getElementById("m"), rt = document.getElementById("rt");
  document.getElementById("rf").onchange = async e => {
    const f = e.target.files[0]; if (!f) return; m.className = "msg"; m.textContent = "Reading your file...";
    try { const r = await api("/api/onboarding/resume", { method: "POST", body: await f.arrayBuffer(), headers: { "content-type": f.type || "text/plain" } }); rt.value = r.text; m.className = "msg ok"; m.textContent = `Found ${r.profile.roles.length} roles and ${r.profile.skills.length} skills.`; }
    catch (err) { m.className = "msg err"; m.textContent = err.message; }
  };
  document.getElementById("go").onclick = async e => {
    const types = [...document.querySelectorAll("input[name=t]:checked")].map(x => x.value);
    e.target.disabled = true; m.className = "msg"; m.textContent = "Searching public feeds for you...";
    try { const r = await api("/api/onboarding", { method: "POST", body: JSON.stringify({ leadTypes: types, resumeText: rt.value, roles: document.getElementById("ro").value, remoteOnly: document.getElementById("rm").checked }) });
      S = await api("/api/app/state"); view = "leads"; shell(); }
    catch (err) { e.target.disabled = false; m.className = "msg err"; m.textContent = err.message + (err.body?.upgrade ? " Upgrade in Settings to add more." : ""); }
  };
}
// Connect Google (server src/google_connect.ts, migration 0097): a separate consent after sign-in; replies from your leads land in Accounts and campaigns send on their own (the owner 12-20); review is an opt-in
// the consent's ?google=<result> is read once and taken off the URL, so a later Disconnect or reload never shows a stale "connected"
let GOOGLE_BACK = new URLSearchParams(location.search).get("google") || "", GOOGLE_POLLS = 0;
if (GOOGLE_BACK) { const u = new URL(location.href); u.searchParams.delete("google"); history.replaceState(null, "", u); }
async function google() {
  const el = document.getElementById("gcard"); if (!el) return;
  const g = await api("/api/settings/google").catch(() => null);
  const shown = GOOGLE_BACK; GOOGLE_BACK = "";
  const back = { connected: "Google is connected.", denied: "The consent was cancelled.", scopes: "Gmail read was not granted: connect again and keep it ticked.", expired: "That consent expired: connect again.", signin: "Sign in as the same person, then connect again.", failed: "Google did not finish: connect again." }[shown] || "";
  const h = '<h2 style="margin-top:0">Connect Google</h2>';
  if (!g) { el.innerHTML = h + '<p class="sub">Not readable right now.</p>'; return; }
  if (!g.available) { el.innerHTML = h + '<p class="sub">Google is not set up on this server.</p>'; return; }
  if (!g.connected) {
    el.innerHTML = h + `<p class="sub">Gmail, Calendar and Contacts. Replies from your leads show up in Accounts, and your campaigns send on their own schedule, follow-ups included, within the daily cap; a reply or a bounce stops them. Google asks for this separately from sign-in.</p>${back ? `<p class="msg">${esc(back)}</p>` : ""}<button class="btn primary" id="gconn">Connect Google</button><div class="msg" id="gm"></div>`;
    document.getElementById("gconn").onclick = async e => { e.target.disabled = true; try { location.href = (await api("/api/settings/google/connect", { method: "POST", body: "{}" })).url; } catch (er) { e.target.disabled = false; const m = document.getElementById("gm"); m.className = "msg err"; m.textContent = er.message; } };
    return;
  }
  const drafts = (g.drafts || []).map(d => `<div class="card" style="margin:8px 0"><b>${esc(d.to)}</b>: ${esc(d.subject)}<p class="sub" style="white-space:pre-wrap">${esc((d.body || "").slice(0, 600))}</p><button class="btn primary" data-gok="${esc(d.id)}">Send</button> <button class="btn" data-gno="${esc(d.id)}">Discard</button></div>`).join("");
  const sn = g.sending || {};
  const sendLine = `<p class="sub">${sn.paused ? `Sending is paused${sn.reason ? ` (${esc(sn.reason)})` : ""}.` : "Sending on its own."} ${sn.sentToday ?? 0} sent today, ${sn.queued ?? 0} scheduled${sn.slotsLeft != null ? `, ${sn.slotsLeft} left under today's cap` : ""}.</p>`;
  const syncing = !g.lastSyncAt && !g.lastError;
  if (syncing && (GOOGLE_POLLS++ < 30)) setTimeout(() => { if (document.getElementById("gcard")) google(); }, 3000);   // the first sync starts at Allow: show it and refresh until it lands
  el.innerHTML = h + `<p>Connected: <b>${esc(g.email)}</b></p><p class="sub">${syncing ? "Syncing your inbox..." : `Last sync ${esc(new Date(g.lastSyncAt).toLocaleString())}${g.lastError ? ` (${esc(g.lastError)})` : ""} · <a href="/?view=accounts" id="gacc">${g.repliesSynced ?? 0} ${g.repliesSynced === 1 ? "reply" : "replies"} in Accounts</a>`}</p>${back ? `<p class="msg ok">${esc(back)}</p>` : ""}
   ${sendLine}${drafts ? `<p class="sub">Waiting for your review</p>${drafts}` : ""}<button class="btn" id="gpause">${sn.paused ? "Resume sending" : "Pause sending"}</button> <label class="sub"><input type="checkbox" id="greview"${sn.review ? " checked" : ""}> Review each email before it sends</label><br><button class="btn" id="gsync">Sync now</button> <button class="btn" id="gdis">Disconnect</button>`;
  document.getElementById("gpause").onclick = async e => { e.target.disabled = true; await api("/api/settings/google/sending", { method: "PUT", body: JSON.stringify({ paused: !sn.paused }) }).catch(() => {}); google(); };
  document.getElementById("greview").onchange = async e => { await api("/api/settings/google/sending", { method: "PUT", body: JSON.stringify({ review: e.target.checked }) }).catch(() => {}); google(); };
  document.getElementById("gacc")?.addEventListener("click", ev => { ev.preventDefault(); view = "accounts"; history.replaceState(null, "", "/?view=accounts"); shell(); });
  document.getElementById("gsync").onclick = async e => { e.target.disabled = true; await api("/api/settings/google/sync", { method: "POST", body: "{}" }).catch(() => {}); google(); };
  document.getElementById("gdis").onclick = async e => { e.target.disabled = true; el.querySelector(".msg.ok")?.remove(); await api("/api/settings/google", { method: "DELETE" }).catch(() => {}); google(); };
  el.querySelectorAll("[data-gok]").forEach(b => b.onclick = async () => { b.disabled = true; await api(`/api/google/send/${encodeURIComponent(b.dataset.gok)}/approve`, { method: "POST", body: "{}" }).catch(() => {}); google(); });
  el.querySelectorAll("[data-gno]").forEach(b => b.onclick = async () => { await api(`/api/google/send/${encodeURIComponent(b.dataset.gno)}/discard`, { method: "POST", body: "{}" }).catch(() => {}); google(); });
}
async function settings() {
  const el = document.getElementById("main"), p = S.plan;
  const packs = await api("/api/billing/packs").catch(() => ({ packs: [], pro: {} }));
  const key = await api("/api/settings/model-key").catch(() => ({ set: false }));
  el.innerHTML = `<h1>Settings</h1><p class="sub">${esc(S.email)} · workspace ${esc(S.workspace)}</p>
  <div class="card"><h2 style="margin-top:0">Plan</h2><p>${p.plan === "pro" ? (p.trial ? `Pro trial until ${new Date(p.trialEndsAt).toLocaleDateString()}, no card needed.` : "Pro.") : "Free: 1 lead type, 100 leads a month."}</p>
   <div class="grid3"><div class="card" style="margin:0"><b>Free · self-host</b><br>$0. Run it yourself from the public repo. Here on the hosted app, Free is 1 lead type and 100 leads a month.</div><div class="card" style="margin:0"><b>Pro · $23 a month</b><br>Or $230 a year, 2 months free. Hosted by us, no setup. All lead types, no monthly cap, 3 members, 14-day trial.</div><div class="card" style="margin:0"><b>Full Service · $1,999 founding</b><br>$2,999 list. We run your whole job search; you show up and close the interview. Hired in 90 days or your money back.</div></div>
   <div class="row" style="margin-top:12px">${p.plan === "pro" && !p.trial && p.status === "active" ? '<button class="btn" id="portal">Manage billing</button>' : '<button class="btn primary" id="up">Upgrade to Pro, $23 a month</button> <button class="btn" id="upy">Yearly, $230 (2 months free)</button>'}
   <a class="btn" href="${esc(S.call.pricing)}" target="_blank" rel="noopener">Questions? Book a call</a></div>
<div class="msg" id="bm"></div></div>
  <div class="card"><h2 style="margin-top:0">Your model key</h2><p class="sub">AI drafts run on your own Anthropic or OpenAI key. Paste it here once. The key is stored encrypted on the server and never shown again.</p>
   ${key.set ? `<p>Saved: ${esc(key.provider)} key ending <b>${esc(key.last4)}</b> <button class="btn" id="kdel">Remove</button></p>` : `<p class="msg">No key yet: add one to use AI draft.</p>`}
   <label for="kv">${key.set ? "Replace key" : "Add key"}</label><input id="kv" type="password" autocomplete="off" placeholder="sk-ant-..."><button class="btn" id="ksave" style="margin-top:8px">Save key</button><div class="msg" id="km"></div></div>
  <div class="card" id="gcard"><h2 style="margin-top:0">Connect Google</h2><p class="sub">Checking</p></div>
  <div class="card"><h2 style="margin-top:0">Upwork alerts</h2><p class="sub">Paste one of your own Upwork job-alert emails (or forward them with a mail rule). We score the jobs for you; you review and send each proposal yourself. We never log in to Upwork.</p>
   <textarea id="ua" placeholder="Paste the alert email here"></textarea><button class="btn" id="uab" style="margin-top:8px">Add jobs from this email</button><div class="msg" id="uam"></div></div>
  <div class="card"><h2 style="margin-top:0">Need a custom system?</h2><p class="sub">Utopia builds custom lead and outreach systems.</p><a class="btn primary" href="${esc(S.call.settings)}" target="_blank" rel="noopener">Book a call with Utopia</a></div>
  <div class="card"><h2 style="margin-top:0">Profile</h2><p class="sub">${esc((S.profile?.roles || []).join(", ") || "no roles")} · ${esc((S.profile?.skills || []).slice(0, 8).join(", "))}</p><button class="btn" id="redo">Change lead types or profile</button>
   <button class="btn" id="out" style="margin-left:8px">Sign out</button></div>`;
  const bm = document.getElementById("bm");
  const go = async (what, b) => { b.disabled = true; try { const r = await api("/api/billing/checkout", { method: "POST", body: JSON.stringify({ what }) }); location.href = r.url; } catch (e) { b.disabled = false; bm.className = "msg err"; bm.textContent = e.message; } };
  document.getElementById("up")?.addEventListener("click", e => go("pro", e.target));
  document.getElementById("upy")?.addEventListener("click", e => go("pro_yearly", e.target));
  const upBtn = document.getElementById(WANT_PLAN === "pro_yearly" ? "upy" : "up");
  let started = false; try { started = !!sessionStorage.getItem("ee_plan_started"); sessionStorage.setItem("ee_plan_started", "1"); } catch {}
  if (WANT_PLAN && upBtn && !started) go(WANT_PLAN, upBtn);
    document.getElementById("portal")?.addEventListener("click", async e => { try { location.href = (await api("/api/billing/portal", { method: "POST" })).url; } catch (er) { bm.className = "msg err"; bm.textContent = er.message; } });
  document.getElementById("ksave").onclick = async () => { const km = document.getElementById("km"); try { await api("/api/settings/model-key", { method: "PUT", body: JSON.stringify({ key: document.getElementById("kv").value }) }); S.hasModelKey = true; settings(); } catch (e) { km.className = "msg err"; km.textContent = e.message; } };
  document.getElementById("kdel")?.addEventListener("click", async () => { await api("/api/settings/model-key", { method: "DELETE" }); settings(); });
  document.getElementById("uab").onclick = async () => { const m = document.getElementById("uam"); try { const r = await api("/api/inbound/upwork-alert", { method: "POST", body: JSON.stringify({ text: document.getElementById("ua").value }) }); m.className = "msg ok"; m.textContent = `Found ${r.found} job${r.found === 1 ? "" : "s"}, added ${r.added}.`; } catch (e) { m.className = "msg err"; m.textContent = e.message; } };
  google();
  document.getElementById("redo").onclick = () => onboarding();
  document.getElementById("out").onclick = async () => { await api("/api/auth/sign-out", { method: "POST", body: "{}" }).catch(() => {}); location.href = "/"; };
}
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
boot();
