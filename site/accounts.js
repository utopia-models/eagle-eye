// eagleeye.sh/accounts (fleet#10555): the people who replied or held a call. A reply turns a lead into an account (Tyler's first-reply rule).
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VIA = { reply: 'First reply', held_call: 'Call held' };
  const day = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const ago = t => { const m = (Date.now() - Date.parse(t)) / 6e4; if (!(m >= 0)) return ''; return m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  (async () => {
    let d;
    try { const r = await fetch('/accounts/data.json'); if (!r.ok) throw new Error(r.status); d = await r.json(); }
    catch (e) { $('status').textContent = 'Accounts could not load. Reload the page to try again.'; return; }
    $('status').textContent = d.rows.length ? `${d.rows.length} accounts, each one a lead that got a reply or a call` : 'No accounts yet.';
    $('table').hidden = !d.rows.length;
    $('rows').innerHTML = d.rows.map(r => `<tr><td><span class="chip">${esc(r.origin)}</span></td><td class="h-state">${esc(r.status)}</td>` +
      `<td>${esc(VIA[r.via] || r.via || '')}</td><td>${esc(r.channel || '')}</td><td class="h-reply"><time datetime="${esc(r.last_reply_at || '')}">${esc(r.last_reply_at ? day(r.last_reply_at) : '')}</time></td><td class="h-ago"><time datetime="${esc(r.connected_at)}" title="${esc(r.connected_at)}">${esc(r.connected_at ? ago(r.connected_at) : '')}</time></td></tr>`).join('');
  })();
})();
