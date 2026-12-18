// THE RECORD FIELDS (the owner 12-10 ~22:20 Cairo: "better insight on the leads and the accounts"; 12-11: "Don't brute force the removal of insight. I want full cleanup."):
// every Leads row and every account page shows its five fields ON the record, copied from HubSpot's record view (last activity, next activity with its due
// date, engagement): Last touch · Next step (due) · Viewed (who viewed what) · Video (link + views, UTO-13607) · Last reply.
// Data: GET /api/lead-facts (ui/lead_facts.py on the UI server, 2 min fresh): leads by one-shot slug and job tag, accounts by company, who viewed by company.
// An account page adds its video log (GET /api/v2/accounts/<id>/videos) and its own last in/out, next step and last said from /api/accounts.
const EERecord = (() => {
  let F = null, AT = 0, BUSY = null;
  const css = `.rec{display:flex;flex-wrap:wrap;gap:4px 14px;font:500 12px/1.35 Inter,sans-serif;color:var(--ds-gray-900)}
.rec .rf{display:inline-flex;min-width:0;max-width:100%;align-items:baseline;gap:5px}
.rec .rf>i{font-style:normal;font-weight:600;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--ds-gray-700)}
.rec .rf>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rec .rf.on>span{color:var(--uto-color-accent-text)}.rec .rf.none>span{color:var(--ds-gray-600)}
.rec a{color:var(--uto-color-accent-text);text-decoration:underline;text-underline-offset:2px}
.recp{display:grid;grid-template-columns:120px minmax(0,1fr);gap:8px 14px;font:500 13px/1.45 Inter,sans-serif}
.recp>i{font-style:normal;font-weight:600;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ds-gray-700);padding-top:2px}
.recp>div{min-width:0;color:var(--ds-gray-1000);overflow-wrap:anywhere}.recp .m{color:var(--ds-gray-700);font-size:12px}
.recp a{color:var(--uto-color-accent-text);text-decoration:underline;text-underline-offset:2px}
@media (max-width:760px){.rec{gap:3px 10px}.rec .rf{flex-basis:100%}.recp{grid-template-columns:92px minmax(0,1fr)}}`;
  if (!document.getElementById("ee-record-css")) { const s = document.createElement("style"); s.id = "ee-record-css"; s.textContent = css; document.head.appendChild(s); }
  const esc = s => EE.esc(s), norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const when = ts => ts ? EE.cairoAt(ts) : "";
  const ago = ts => { if (!ts) return ""; const m = Math.round((Date.now() - Date.parse(ts)) / 60000); if (!isFinite(m)) return ""; const a = Math.abs(m), t = a < 60 ? a + " min" : a < 2880 ? Math.round(a / 60) + " h" : Math.round(a / 1440) + " d"; return m >= 0 ? t + " ago" : "in " + t; };

  async function load(force = false) {
    if (BUSY || !EE_OWNER) return BUSY || F;   // another workspace has no owner-only facts: its rows read their own timeline (below)
    if (!force && Date.now() - AT < 120000) return F;   // one read per 2 min, a failed one too (the rows then simply show no record line)
    AT = Date.now();
    BUSY = fetch(EE_URL("/api/lead-facts"), {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(d => { if (d && d.leads) F = d; return F; })
      .catch(() => F).finally(() => { BUSY = null; });
    const d = await BUSY;
    paint();
    return d;
  }
  /** The lead's five fields: by its one-shot slug, else its job tag (the digits after the slug's last dash). */
  function forLead(r) {
    if (!F) return null;
    const slug = r.oneshotJob?.slug || r.oss?.slug || null, tag = String(r.job_tag || "");
    return (slug && F.leads[slug]) || (tag && F.tags[tag] && F.leads[F.tags[tag]]) || null;
  }
  /** An account's five fields: the founder-lead roll-up for its company (when it has one) and who viewed, by name or company. */
  function forAccount(a) {
    if (!F) return {roll: null, views: []};
    const keys = [norm(a.company), norm(a.name)].filter(Boolean);
    const roll = keys.map(k => F.accounts[k]).find(Boolean) || null;
    const views = keys.flatMap(k => F.views[k] || []).sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
    return {roll, views};
  }

  const touchText = t => t ? `${t.what} · ${ago(t.at)}` : "none yet";
  const stepText = s => s ? EE.nextWord(s.what) + (s.due ? " · due " + when(s.due) : "") : "none";
  const viewText = v => !v ? "—" : v.n ? `${v.n} view${v.n === 1 ? "" : "s"}${v.last_at ? " · " + ago(v.last_at) : ""}${(v.items || []).find(x => x.who) ? " · " + (v.items.find(x => x.who).who) : ""}` : v.tracker === "live" ? "no views" : "tracker pending";
  const vidText = v => !v || v.state === "none" ? "no video" : `${v.state}${v.watch_pct ? " " + v.watch_pct + "%" : ""}${v.views ? " · " + v.views + " view" + (v.views === 1 ? "" : "s") : ""}`;
  const replyText = r => !r || r.status === "none" ? "no reply" : `${r.status}${r.at ? " · " + ago(r.at) : ""}${r.text ? " · “" + String(r.text).slice(0, 60) + "”" : ""}`;
  const cell = (k, txt, tone, title, link) => `<span class="rf ${tone || ""}" data-rf="${k}" title="${esc(title || txt)}"><i>${k}</i><span>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(txt)}</a>` : esc(txt)}</span></span>`;
  // S2: a product row shows only Last touch and Next step (Viewed, Video and Reply are the fleet's own tracking, internal)
  function fields(f) {
    return cell("Last activity", touchText(f.last_touch), f.last_touch ? "" : "none", f.last_touch ? f.last_touch.what + " " + EE.exact(f.last_touch.at) : "")
      + cell("Next", stepText(f.next_step), f.next_step?.due && Date.parse(f.next_step.due) < Date.now() ? "on" : "", f.next_step ? EE.nextWord(f.next_step.what) + (f.next_step.due ? ", due " + EE.exact(f.next_step.due) : "") : "");
  }
  /** A workspace without the owner's fact files (the demo, a tenant): the same two fields read from the row's own activity, and the next step from where the lead is. */
  const NEXT = {Lead: "Send the first message", Contacted: "Follow up if no reply", Replied: "Reply and book a call", Meeting: "Prepare for the call", Interview: "Prepare for the interview"};
  function ownFacts(r) {
    const acts = (r.activity || []).filter(a => a && a.at && !/^(posted|found)$/i.test(a.what || "")).sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const stage = EE.stageLabel(r.tlx?.status?.label || r.st?.label), what = NEXT[stage] || NEXT.Lead;
    const last = acts[0] ? {what: acts[0].what, at: acts[0].at, channel: "", n: acts.length} : null;
    const day = 86400e3, due = new Date(Date.now() + (stage === "Lead" ? 0 : stage === "Replied" ? day : 3 * day)).toISOString();
    return {last_touch: last, next_step: r.closed ? null : {what, due, source: "stage"}};
  }
  /** The Leads row's line: filled now when the facts are here, else a slot load() fills. */
  function slot(r) {
    const key = esc(r.oneshotJob?.slug || r.oss?.slug || r.job_tag || r.id);
    const f = EE_OWNER ? forLead(r) : ownFacts(r);
    if (EE_OWNER && !F && !BUSY && Date.now() - AT > 120000) setTimeout(load, 0);
    return `<div class="rec" data-record="${key}" data-record-tag="${esc(r.job_tag || "")}">${f ? fields(f) : ""}</div>`;
  }
  function paint() {
    if (!F) return;
    document.querySelectorAll("[data-record]").forEach(el => {
      const slug = el.dataset.record, tag = el.dataset.recordTag, f = F.leads[slug] || (tag && F.tags[tag] && F.leads[F.tags[tag]]);
      if (f) el.innerHTML = fields(f);
    });
    document.querySelectorAll("[data-record-page]").forEach(el => { const r = PAGE_ROWS.get(el.dataset.recordPage); if (r) el.innerHTML = pageBody(r); });
  }

  // ---- the record page (lead page and account page): the same five fields, one per line, with the account's own data where it has it
  const PAGE_ROWS = new Map(), VIDS = new Map();
  function videos(a) {
    const id = a.crm?.contact || a.accountId || a.id, k = String(id);
    if (VIDS.has(k)) return VIDS.get(k);
    VIDS.set(k, null);
    const also = [a.accountId, a.twentyId, a.id, a.name].filter(Boolean).join(",");
    fetch(EE_URL("/api/v2/accounts/" + encodeURIComponent(id) + "/videos", "also=" + encodeURIComponent(also)), {cache: "no-store"}).then(r => r.ok ? r.json() : null)
      .then(d => { VIDS.set(k, d || {rows: [], summary: {sent: 0, watched: 0}}); paint(); }).catch(() => VIDS.set(k, {rows: [], summary: {sent: 0, watched: 0}, failed: true}));
    return null;
  }
  const line = (k, html, m) => `<i>${esc(k)}</i><div data-rp="${esc(k)}">${html}${m ? `<div class="m">${esc(m)}</div>` : ""}</div>`;
  function pageBody(r) {
    if (r.account) {
      const a = r.account, c = a.crm || {}, {roll, views} = forAccount(a);
      const lastIn = c.lastIn || a.last?.at || null, lastOut = c.lastOut || roll?.last_touch?.at || null;
      const lt = [lastOut ? "Out " + ago(lastOut) + (roll?.last_touch && roll.last_touch.at === lastOut ? " · " + roll.last_touch.what : "") : "", lastIn ? "In " + ago(lastIn) + (a.last?.channel ? " · " + a.last.channel : "") : ""].filter(Boolean).join(" · ");
      const n = a.next || (c.next ? {what: c.next, due: null} : null) || roll?.next_step || null;
      const vl = videos(a), vrows = vl?.rows || [];
      const vid = vrows.length ? vrows.slice(0, 3).map(v => `<div>${v.url ? `<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a>` : esc(v.title)} <span class="m">· ${esc(v.channel)} · sent ${esc(when(v.sentAt))} · ${v.stats?.views ? esc(v.stats.views + " view" + (v.stats.views === 1 ? "" : "s") + (v.stats.watchPct != null ? ", watched " + v.stats.watchPct + "%" : "") + " · last " + ago(v.stats.lastViewed)) : v.url ? "not viewed yet" : "link not recorded"}</span></div>`).join("")
        : vl ? esc(roll?.video && roll.video.state !== "none" ? vidText(roll.video) : "No video sent to this account is logged yet") : "…";
      const seen = views.length ? views.slice(0, 3).map(v => `<div>${esc(v.who || "someone")} viewed ${esc(v.what || "a page")} <span class="m">· ${esc(ago(v.at))}</span></div>`).join("") : esc(roll?.viewed?.n ? viewText(roll.viewed) : F ? (F.tracker === "live" ? "No views on record" : "Tracker pending (UTO-12622)") : "…");
      const said = a.last?.said ? `“${esc(a.last.said)}”` + (a.last.at ? ` <span class="m">· ${esc(ago(a.last.at))}</span>` : "") : roll?.reply && roll.reply.status !== "none" ? esc(replyText(roll.reply)) : "No reply on record";
      return line("Last activity", esc(lt || "none on record")) + line("Next step", n ? esc(EE.nextWord(n.what)) + (n.due ? ` <span class="m">· due ${esc(when(n.due))}</span>` : "") : "none", "")
        + line("Who viewed", seen) + line("Video", vid, vl?.summary ? `${vl.summary.sent} sent · ${vl.summary.watched} watched` : "") + line("Last reply", said);
    }
    if (!EE_OWNER) { const o = ownFacts(r); return line("Last activity", esc(touchText(o.last_touch)), o.last_touch ? o.last_touch.n + " event" + (o.last_touch.n === 1 ? "" : "s") + " on record" : "") + line("Next step", esc(stepText(o.next_step)), ""); }
    const f = forLead(r);
    if (!f) return F ? `<div class="m" style="grid-column:1/-1">No activities, views or replies on record for this lead yet.</div>` : `<div class="m" style="grid-column:1/-1">…</div>`;
    const vids = f.video?.url ? `<a href="${esc(f.video.url)}" target="_blank" rel="noopener">${esc(vidText(f.video))}</a>` : esc(vidText(f.video));
    const seen = (f.viewed?.items || []).length ? f.viewed.items.slice(0, 3).map(v => `<div>${esc(v.who || "someone")} · ${esc(v.what || "")}${v.n > 1 ? " ×" + v.n : ""} <span class="m">· ${esc(ago(v.at))}</span></div>`).join("") : esc(viewText(f.viewed));
    return line("Last activity", esc(touchText(f.last_touch)), f.last_touch ? f.last_touch.n + " activit" + (f.last_touch.n === 1 ? "y" : "ies") + " in all" : "")
      + line("Next step", esc(stepText(f.next_step)), "") + line("Who viewed", seen) + line("Video", vids, f.video?.sent_at ? "sent " + when(f.video.sent_at) : "")
      + line("Last reply", esc(replyText(f.reply)), f.reply?.via || "");
  }
  /** The record page's block (detail.js draws it near the top of a lead or account page). */
  function page(r) {
    const k = String(r.id);
    PAGE_ROWS.set(k, r);
    if (!F && !BUSY && Date.now() - AT > 120000) setTimeout(load, 0);
    return `<div class="recp" data-record-page="${esc(k)}">${pageBody(r)}</div>`;
  }
  load();
  setInterval(() => { if (!document.hidden) load(true); }, 120000);
  return {load, slot, page, forLead, forAccount, fields};
})();
window.EERecord = EERecord;
