// MONEY view: what Eagle Eye opens on (Tyler cards 12-03, "Money first"; mockup research_notes/eagle_eye_cards_1203/c1_A_money_first.png).
// December cash landed against $2,000 (GET /api/money -> goals/packs/revenue/sources/bank_landed.py), then ONE outcome number per area:
// Hunts = sent in 7 days, Roosts = people waiting on a reply, Job hunt = replies; then the people waiting on a reply.
// Real data only: a source that cannot be read says "Unknown", never a zero.
const EEMoney = (() => {
  const GOAL = 2000;
  const css = `
.mn-cash{padding:20px 24px 4px;max-width:760px}
.mn-cap{font:600 11px/1 Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--uto-color-geist-gray-800)}
.mn-big{margin-top:10px;font:600 44px/1 Inter,sans-serif;letter-spacing:-.02em;color:var(--uto-color-accent);font-variant-numeric:tabular-nums}
.mn-big small{margin-left:8px;font:600 16px/1 Inter,sans-serif;letter-spacing:0;color:var(--uto-color-ink-3)}
.mn-bar{height:6px;margin:12px 0 8px;border-radius:3px;background:var(--uto-color-surface-hover);overflow:hidden}
.mn-bar b{display:block;height:100%;background:linear-gradient(var(--uto-color-accent),var(--uto-color-accent)))}
.mn-sub{font:400 12px/1.4 Inter,sans-serif;color:var(--uto-color-ink-3)}
.mn-tile{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;max-width:760px;padding:16px 24px;border:0;border-bottom:1px solid var(--uto-color-surface-hover);background:none;text-align:left;color:inherit;cursor:pointer;font-family:Inter,sans-serif}
a.mn-tile{text-decoration:none}
.mn-tile:hover{background:var(--uto-color-bg)}
.mn-tile .l{display:block;font:600 14px/1.3 Inter,sans-serif;color:var(--uto-color-ink)}
.mn-tile .s{display:block;margin-top:2px;font:400 12px/1.4 Inter,sans-serif;color:var(--uto-color-ink-3)}
.mn-tile .n{font:600 30px/1 Inter,sans-serif;color:var(--uto-color-accent);font-variant-numeric:tabular-nums}
.mn-tile .n.unk{font-size:14px;color:var(--uto-color-ink-3)}
.mn-h{max-width:760px;margin:20px 0 0;padding:0 24px 8px;font:600 11px/1 Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--uto-color-geist-gray-800)}
.mn-row{max-width:760px;padding:12px 24px;border-bottom:1px solid var(--uto-color-surface-hover);cursor:pointer}
.mn-row:hover{background:var(--uto-color-bg)}
.mn-row .nm{margin-top:7px;font:600 15px/1.3 Inter,sans-serif;color:var(--uto-color-ink)}
.mn-row .m{margin-top:2px;font:400 12px/1.4 Inter,sans-serif;color:var(--uto-color-ink-3)}
.mn-chip{display:inline-flex;align-items:center;height:22px;margin-right:6px;padding:0 9px;border:1px solid var(--uto-color-geist-gray-400);border-radius:999px;font:600 11px/1 Inter,sans-serif;color:var(--uto-color-ink-2);white-space:nowrap}
.mn-chip.gold{border-color:var(--uto-color-geist-gray-500);color:var(--uto-color-accent)}
@media (max-width:760px){.mn-cash,.mn-tile,.mn-row{padding-left:14px;padding-right:14px}.mn-h{padding-left:14px}}`;
  if (!document.getElementById("ee-money-css")) { const s = document.createElement("style"); s.id = "ee-money-css"; s.textContent = css; document.head.appendChild(s); }

  const json = u => fetch(u, {cache: "no-store"}).then(x => { if (!x.ok) throw new Error("HTTP " + x.status); return x.json(); });
  // Hunts sent in the last 7 days: the sent hunts the feed holds (sent_at inside the window), every page
  async function sentIn7d() {
    const since = Date.now() - 7 * 864e5; let n = 0, cursor = null;
    for (let i = 0; i < 10; i++) {
      const d = await json(EE_URL("/api/v2/hunts", "state=sent&posted=week&limit=100&_=" + Date.now() + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")));
      n += (d.items || []).filter(h => h.state?.sent_at && Date.parse(h.state.sent_at) >= since).length;
      if (!d.next_cursor) return n;
      cursor = d.next_cursor;
    }
    return n;
  }
  async function load() {
    const [bank, sent, readout, brand] = await Promise.all([json(EE_URL("/api/money")).catch(() => null), sentIn7d().catch(() => null), json("/api/readout").catch(() => null), json(EE_URL("/api/brand")).catch(() => null)]);
    return {bank, sent, upworkReplies: readout?.totals?.replied ?? null, brand};
  }

  const waiting = roosts => (roosts || []).filter(x => x.roost?.next?.what === "Reply").sort((a, b) => Date.parse(a.roost.last?.at || a.roost.next.due || 0) - Date.parse(b.roost.last?.at || b.roost.next.due || 0));
  const jobStats = j => {
    const st = Object.fromEntries((j?.summary?.stages || []).map(s => [s.stage, s.count]));
    return {replies: ["replied", "screen_booked", "interviewing", "offer", "paid"].reduce((a, k) => a + (st[k] || 0), 0), applied: (j?.summary?.total || 0) - (st.target || 0)};
  };
  const tile = (tab, label, sub, n) => `<button type="button" class="mn-tile" data-tab="${tab}"><span><span class="l">${EE.esc(label)}</span><span class="s">${sub}</span></span><span class="n${n == null ? " unk" : ""}">${n == null ? "Unknown" : EE.esc(n)}</span></button>`;
  const since = ts => { if (!ts) return "—"; const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000)); return (m <= 120 ? m + " min" : m < 2880 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d") + " ago"; };
  const NAME = {client: "Client", prospect: "Prospect", warm_prospect: "Warm prospect", friend: "Friend", close_friend: "Close friend", owner: "Owner", upwork: "Upwork"};

  function row(x) {
    const r = x.roost, n = r.next || {}, tab = r.view === "hunts" ? "hunts" : "roosts";
    return `<div class="mn-row" data-tab="${tab}"><span class="mn-chip">${EE.esc(NAME[r.type] || String(r.type || "person").replace(/_/g, " "))}</span>${r.status && r.status !== r.type && r.status !== r.relationship ? `<span class="mn-chip ${/active|live|contract/.test(r.status) ? "gold" : ""}">${EE.esc(r.status)}</span>` : ""}
      <div class="nm">${EE.esc(r.name)}</div>
      <div class="m">${n.due ? "Due " + EE.esc(EE.day(n.due)) + " · " : ""}last touch ${EE.esc(since(r.last?.at))}${r.last?.channel ? " · " + EE.esc(r.last.channel) : ""}</div></div>`;
  }

  // BRAND HUB (UTO-13077, Tyler ask 6635): the personal brand and the place people come back to (tyleryouk.com), one live check per page. Unreadable = Unknown, never "up".
  function brandHub(b) {
    const rows = b ? (b.pages || []).map(p => `<a class="mn-tile" href="${EE.esc(p.url)}" target="_blank" rel="noopener"><span><span class="l">${EE.esc(p.name)}</span><span class="s">${EE.esc(p.path)}${p.ok ? " · " + p.ms + " ms" : ""}</span></span><span class="n" style="font-size:14px;${p.ok ? "" : "color:var(--uto-color-ink-3)"}">${p.ok ? "Live" : p.status ? "Not live (" + p.status + ")" : "No answer"}</span></a>`).join("")
      : `<div class="empty">${EE.icon("inbox")}Unknown: the brand site could not be checked</div>`;
    return `<div class="mn-h">Brand hub · ${EE.esc(b?.site ? b.site.replace(/^https?:\/\//, "") : "tyleryouk.com")}${b?.checked_at ? " · checked " + EE.esc(since(b.checked_at)) : ""}</div>` + rows;
  }
  function list(d, roosts, jobhunt) {
    if (!d) return `<div class="empty">${EE.icon("inbox")}Loading</div>`;
    const b = d.bank, w = waiting(roosts), js = jobhunt ? jobStats(jobhunt) : null;
    const landed = b && b.landed_usd != null ? Number(b.landed_usd) : null;
    const month = b?.month ? EE.fmt(b.month + "-15T12:00:00Z", {month: "long"}) : "This month";
    const dim = b?.month ? new Date(Date.UTC(+b.month.slice(0, 4), +b.month.slice(5, 7), 0)).getUTCDate() : null;
    const left = dim ? dim - Number(EE.fmt(Date.now(), {day: "numeric"})) : null;
    const cash = `<div class="mn-cash"><div class="mn-cap">${EE.esc(month)} cash landed</div>
      ${landed == null ? `<div class="mn-big" style="font-size:22px">Unknown<small>the bank feed could not be read</small></div>`
        : `<div class="mn-big">$${landed.toLocaleString("en-US", {maximumFractionDigits: 0})}<small>of $${GOAL.toLocaleString("en-US")}</small></div>
      <div class="mn-bar"><b style="width:${Math.min(100, landed / GOAL * 100)}%"></b></div>
      <div class="mn-sub">${left != null ? left + " days left · " : ""}client cash only · bank feed read ${b.fetched_at ? EE.esc(EE.exact(new Date(b.fetched_at * 1000).toISOString())) : "—"}${b.review ? ` · ${b.review} credit${b.review === 1 ? "" : "s"} to review, not counted` : ""}</div>`}</div>`;
    const replies = js && d.upworkReplies != null ? js.replies + d.upworkReplies : null;
    const rb = b?.roosts;   // the Roosts number (books only): roost cash landed this month + roosts that paid
    const roostTile = tile("roosts", "Roosts · cash landed", rb ? `${rb.paying} paying roost${rb.paying === 1 ? "" : "s"} this month${rb.names?.length ? " · " + rb.names.map(n => EE.esc(n)).join(", ") : ""} · from the books` : "the books could not be read", rb ? "$" + Number(rb.cash_usd).toLocaleString("en-US", {maximumFractionDigits: 0}) : null);
    const deals = roosts ? roosts.filter(x => (x.roost?.view === "hunts" || x.roost?.connected) && (x.roost?.deals || []).length) : null;   // open deals: Hunts rows, and connected roosts that still have one (Tyler 12-04)
    return cash
      + tile("hunts", "Hunts · replies", js && d.upworkReplies != null ? `all time: ${d.upworkReplies} Upwork, ${js.replies} jobs${d.sent != null ? " · " + d.sent + " sent in 7 days" : ""}` : "", replies)
      + roostTile
      + tile("hunts", "Hunts · open deals", roosts ? `${deals.length} prospect${deals.length === 1 ? "" : "s"} with a deal · ${w.length} people owed a reply` : "", deals ? deals.length : null)
      + brandHub(d.brand)
      + `<div class="mn-h">Replies owed · oldest first</div>` + (roosts ? (w.length ? w.map(row).join("") : `<div class="empty">${EE.icon("check")}Nobody is waiting on a reply</div>`) : `<div class="empty">${EE.icon("inbox")}Unknown: the roosts could not be read</div>`);
  }
  function bar(d) {
    return `<span class="text-[13px] text-mute">Money</span><span class="ml-auto inline-flex items-center gap-2 text-[12px] text-dim"><span class="dot-live"></span>live</span>`;
  }
  return {load, list, bar};
})();
window.EEMoney = EEMoney;
