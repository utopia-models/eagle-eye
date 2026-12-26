// eagleeye.sh/leads (fleet#10554): one list of every lead with kind chips, Needs me by default. A copy of Linear's custom
// views (https://linear.app/docs/custom-views): saved views as tabs over one table, filter chips under them, the view in the URL.
(() => {
  const VIEWS = [['needs', 'Needs me'], ['sent', 'Sent'], ['all', 'All']];
  const KINDS = [['upwork', 'Upwork'], ['founder', 'Founder'], ['cold_apps', 'Jobs'], ['sprint', 'Funding'], ['investor', 'Investor']];
  const LABEL = Object.fromEntries(KINDS);
  const qs = new URLSearchParams(location.search);
  const S = { view: VIEWS.some(v => v[0] === qs.get('view')) ? qs.get('view') : 'needs', kind: LABEL[qs.get('kind')] ? qs.get('kind') : null, data: null, limit: 40 };
  const $ = id => document.getElementById(id);
  // The page names its data: /leads reads the worker's /leads/data.json; /demo/ sets data-src="/demo/data.json" (sample rows,
  // filtered here by the same view states the worker uses) and never calls the live source (fleet#19109).
  const SRC = document.querySelector('[data-src]')?.dataset.src || null;
  const STATES = { needs: ['building', 'recorded'], sent: ['sent'], all: null };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = t => { const m = ((S.now || Date.now()) - Date.parse(t)) / 6e4; if (!(m >= 0)) return ''; return m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  const url = () => { const q = new URLSearchParams(); if (S.view !== 'needs') q.set('view', S.view); if (S.kind) q.set('kind', S.kind);
    history.replaceState(null, '', location.pathname + (q.size ? '?' + q : '')); };

  function render() {
    $('views').innerHTML = VIEWS.map(([k, l]) => `<button type="button" role="tab" data-view="${k}" aria-selected="${k === S.view}">${l}</button>`).join('');
    const rows = S.data?.rows || [];
    const n = k => rows.filter(r => r.kind === k).length;
    $('kinds').innerHTML = `<button type="button" class="chip" data-kind="" aria-pressed="${!S.kind}">All <span>${rows.length}</span></button>` +
      KINDS.map(([k, l]) => `<button type="button" class="chip k-${k}" data-kind="${k}" aria-pressed="${S.kind === k}">${l} <span>${n(k)}</span></button>`).join('');
    if (!S.data) return;
    const all = rows.filter(r => !S.kind || r.kind === S.kind), shown = all.slice(0, S.limit);
    $('status').textContent = shown.length ? `${all.length} leads${S.data.partial ? ' (some kinds did not load)' : ''}` : 'No leads in this view.';
    $('table').hidden = !shown.length;
    $('more').hidden = all.length <= shown.length; $('more').textContent = `Show more (${all.length - shown.length} left)`;
    $('rows').innerHTML = shown.map(r => `<tr data-kind="${esc(r.kind)}"><td><span class="chip k-${esc(r.kind)}">${esc(LABEL[r.kind] || r.kind)}</span></td>` +
      `<td class="h-title">${esc(r.title)}${r.fit != null ? ` <span class="h-fit">fit ${esc(r.fit)}</span>` : ''}</td>` +
      `<td class="h-state">${esc(r.state?.label || '')}</td><td class="h-ago"><time datetime="${esc(r.posted_at)}">${esc(r.posted_at ? ago(r.posted_at) : '')}</time></td></tr>`).join('');
  }
  async function load() {
    S.data = null; render(); $('status').textContent = 'Loading leads…'; $('table').hidden = true;
    try {
      const r = await fetch(SRC || `/leads/data.json?view=${S.view}`);
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      // sample rows keep their age: times are read against the file's own `at`
      if (SRC) { const keep = STATES[S.view]; d.rows = (d.rows || []).filter(x => !keep || keep.includes(x.state?.key)); S.now = Date.parse(d.at) || null; }
      S.data = d;
    } catch (e) { $('status').textContent = 'Leads could not load. Reload the page to try again.'; return; }
    render();
  }
  document.addEventListener('click', e => {
    const v = e.target.closest('[data-view]'), k = e.target.closest('#kinds [data-kind]');
    if (v && v.dataset.view !== S.view) { S.view = v.dataset.view; S.limit = 40; url(); load(); }
    if (k) { S.kind = k.dataset.kind || null; S.limit = 40; url(); render(); }
    if (e.target.closest('#more')) { S.limit += 40; render(); }
  });
  load();
})();
