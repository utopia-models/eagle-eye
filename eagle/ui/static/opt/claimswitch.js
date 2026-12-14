/* The Claim picker and the Auto-claim switch (fleet#2022 steps 27-28, Tyler 12-01 ~19:50 ET). One file, used by the hunts page and /review/ (web and the Eagle Eye app load the same pages).
   Picker: Claim opens the MY-VOICE variants with the recommended one first (GET /api/vsl/claim-options); his tap claims with that variant (POST /api/vsl/claim {variant}).
   Switch: "Auto-claim all" (GET/POST /api/vsl/auto-claim, Postgres settings.auto_claim). On: every new fitting hunt is claimed with the recommended variant and its script lands in Vizier.
   Off: AI-voice variants run as normal. Voice badge: "AI voice" / "Recorded by Tyler" from the job record's voice field. */
(() => {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const tenant = () => { try { return (typeof EE_TENANT !== "undefined" && EE_TENANT) || new URLSearchParams(location.search).get("tenant") || localStorage.getItem("ee-tenant") || ""; } catch (e) { return ""; } };
  const url = (what, extra) => "/api/vsl/" + what + "?" + new URLSearchParams(Object.assign(tenant() ? {workspace: tenant()} : {}, extra || {})).toString();
  const css = `
.eec-sw{display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid var(--uto-color-geist-gray-300);background:var(--uto-color-bg);font:500 13px/1.35 Inter,system-ui,sans-serif;color:var(--uto-color-ink-2)}
.eec-sw[hidden]{display:none}.eec-sw b{color:var(--uto-color-ink);font-weight:600}.eec-sw .eec-t{min-width:0;flex:1}.eec-sw .eec-s{display:block;color:var(--uto-color-ink-3);font-size:12px}
.eec-sw.on{border-bottom-color:var(--uto-color-geist-gray-500)}.eec-sw.on .eec-st{color:var(--uto-color-accent)}
.eec-tg{flex:none;position:relative;width:46px;height:28px;border-radius:99px;border:1px solid var(--uto-color-geist-gray-500);background:var(--uto-color-surface);cursor:pointer;padding:0}
.eec-tg::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--uto-color-ink-3);transition:transform .15s,background .15s}
.eec-tg[aria-checked=true]{border-color:var(--uto-color-geist-gray-500);background:var(--uto-color-surface)}.eec-tg[aria-checked=true]::after{transform:translateX(18px);background:var(--uto-color-accent)}
.eec-tg:disabled{opacity:.5}
.eec-bd{display:inline-flex;align-items:center;font:600 11.5px/1 Inter,system-ui,sans-serif;padding:3px 8px;border-radius:99px;border:1px solid var(--uto-color-geist-gray-400);color:var(--uto-color-ink-2);white-space:nowrap}
.eec-bd.tyler{border-color:var(--uto-color-geist-gray-500);color:var(--uto-color-accent);background:var(--uto-color-surface)}
.eec-ov{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.62);display:flex;align-items:flex-end;justify-content:center}
.eec-sh{width:100%;max-width:520px;max-height:86vh;overflow:auto;background:var(--uto-color-bg);border:1px solid var(--uto-color-geist-gray-400);border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));font:14px/1.4 Inter,system-ui,sans-serif;color:var(--uto-color-ink)}
@media(min-width:700px){.eec-ov{align-items:center}.eec-sh{border-radius:16px}}
.eec-sh h2{margin:0 0 4px;font:600 16px/1.25 Inter,system-ui,sans-serif}.eec-sh .eec-sub{margin:0 0 12px;color:var(--uto-color-ink-3);font-size:13px;overflow-wrap:anywhere}
.eec-op{display:block;width:100%;text-align:left;margin:0 0 8px;padding:12px;border-radius:12px;border:1px solid var(--uto-color-geist-gray-400);background:var(--uto-color-surface);color:inherit;font:inherit;cursor:pointer}
.eec-op.rec{border-color:var(--uto-color-geist-gray-500);background:var(--uto-color-surface)}.eec-op .eec-n{font-weight:600;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.eec-op .eec-w{display:block;margin-top:4px;color:var(--uto-color-ink-3);font-size:12.5px}.eec-op .eec-id{display:block;margin-top:2px;color:var(--uto-color-geist-gray-800);font:11.5px ui-monospace,monospace}
.eec-op:disabled{opacity:.5}.eec-x{width:100%;padding:12px;border-radius:12px;border:1px solid var(--uto-color-geist-gray-400);background:transparent;color:var(--uto-color-ink-2);font:600 14px Inter,sans-serif}
.eec-er{margin:0 0 8px;color:var(--uto-color-error);font-size:13px}`;
  const style = () => { if (document.getElementById("eec-css")) return; const s = document.createElement("style"); s.id = "eec-css"; s.textContent = css; document.head.appendChild(s); };

  // ---- voice badge: the job record's `voice` ("tyler" | "ai"); a claimed row is Tyler's voice whatever the record says
  // UTO-7849: "Recorded by Tyler" only with a real take (ident.take, or a claim the take hub marks recorded); a claimed hunt with no take yet reads "Your voice" (to record); an AUTO-* render is "AI voice"
  const hasTake = r => !!(r?.ident?.take || r?.claim_view?.recorded || r?.claim?.recorded);
  const voiceOf = r => { const v = r?.ident?.voice || r?.oneshotJob?.voice || r?.oneshot?.voice; if (r?.claim?.claimed || r?.claim_view) return hasTake(r) ? "tyler" : "mine"; if (v === "tyler") return hasTake(r) ? "tyler" : "ai"; return v === "ai" ? v : (r?.oneshotJob || r?.oneshot || r?.ident) ? "ai" : null; };
  const badge = r => { const v = typeof r === "string" ? r : voiceOf(r); return v ? `<span class="eec-bd ${v === "ai" ? "ai" : "tyler"}" data-voice="${v}">${v === "tyler" ? "Recorded by Tyler" : v === "mine" ? "Your voice" : "AI voice"}</span>` : ""; };

  // ---- the picker
  let open = null;
  const close = () => { if (open) { open.remove(); open = null; } };
  async function pick(id, label, onDone) {
    style(); close();
    const ov = document.createElement("div"); ov.className = "eec-ov"; ov.setAttribute("data-claim-picker", ""); open = ov;
    ov.innerHTML = `<div class="eec-sh" role="dialog" aria-modal="true" aria-label="Claim: pick the variant"><h2>Claim: you record this one</h2><p class="eec-sub">${esc(label || id.job || id.hunt || "")}</p><div data-opts><p class="eec-sub">Loading the variants…</p></div><button class="eec-x" type="button" data-x>Cancel</button></div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-x]")) close(); });
    const box = ov.querySelector("[data-opts]");
    let d;
    try { const r = await fetch(url("claim-options", id), {cache: "no-store"}); d = await r.json(); if (!r.ok) throw new Error(d.error || "HTTP " + r.status); }
    catch (e) { box.innerHTML = `<p class="eec-er">Could not load the variants (${esc(e.message)}).</p>`; return; }
    box.innerHTML = (d.options || []).map(o => `<button class="eec-op ${o.recommended ? "rec" : ""}" type="button" data-variant="${esc(o.id)}"><span class="eec-n">${esc(o.name)}${o.recommended ? ` <span class="eec-bd tyler">Recommended</span>` : ""}</span>`
      + `<span class="eec-w">${esc(o.recommended ? d.reason : o.when)}</span><span class="eec-id">${esc(o.id)}</span></button>`).join("");
    box.addEventListener("click", async e => {
      const b = e.target.closest("[data-variant]"); if (!b || b.disabled) return;
      box.querySelectorAll("button").forEach(x => { x.disabled = true; });
      try { const res = await onDone(b.dataset.variant); if (res && res.error) { box.insertAdjacentHTML("afterbegin", `<p class="eec-er">${esc(res.error)}</p>`); box.querySelectorAll("button").forEach(x => { x.disabled = false; }); return; } close(); }
      catch (err) { box.insertAdjacentHTML("afterbegin", `<p class="eec-er">Failed: retry</p>`); box.querySelectorAll("button").forEach(x => { x.disabled = false; }); }
    });
  }

  // ---- the switch
  let SW = {on: false}; const hosts = new Set();
  const paint = h => {
    const on = !!SW.on, err = SW.error;
    h.className = "eec-sw" + (on ? " on" : ""); h.setAttribute("data-autoclaim", on ? "on" : "off");
    h.innerHTML = `<div class="eec-t"><b>Auto-claim all</b> <span class="eec-st">${err ? "unavailable" : on ? "On" : "Off"}</span><span class="eec-s">${err ? "The switch could not be read: " + esc(err) : on
      ? "Every new fitting hunt is claimed with the recommended variant, recorded by you; its script lands in Vizier."
      : "New hunts run with an AI voice as normal. Claim one yourself, or turn this on."}</span></div>`
      + `<button class="eec-tg" type="button" role="switch" aria-checked="${on}" aria-label="Auto-claim all" data-switch ${err ? "disabled" : ""}></button>`;
  };
  async function load() {
    try { const r = await fetch(url("auto-claim"), {cache: "no-store"}); SW = r.ok ? await r.json() : {on: false, error: "HTTP " + r.status}; }
    catch (e) { SW = {on: false, error: "no answer"}; }
    hosts.forEach(paint);
  }
  async function flip(on) {
    const r = await fetch(url("auto-claim"), {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({on, by: "tyler"})});
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
    SW = d; hosts.forEach(paint);
  }
  function mount(el) {
    style(); hosts.add(el); paint(el);
    el.addEventListener("click", async e => {
      const b = e.target.closest("[data-switch]"); if (!b || b.disabled) return;
      b.disabled = true;
      try { await flip(b.getAttribute("aria-checked") !== "true"); } catch (err) { SW = Object.assign({}, SW, {error: err.message}); hosts.forEach(paint); setTimeout(load, 4000); }
      finally { b.disabled = false; window.__eeLive?.refresh?.(); }
    });
    load(); if (!mount.t) mount.t = setInterval(load, 20000);
  }
  window.EEClaim = {pick, mount, badge, voiceOf, state: () => SW};
})();
