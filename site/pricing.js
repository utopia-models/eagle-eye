// eagleeye.sh/pricing (fleet#12800, #12801): plan buttons pick the plan in the waitlist form; the form posts to /api/waitlist
// (a Durable Object in site-worker; nothing is sent to anyone) and the public count reads from the same endpoint.
(() => {
  const form = document.getElementById('wl-form');
  const msg = document.getElementById('wl-msg');
  const countEl = document.getElementById('wl-count');
  const label = document.getElementById('wl-count-label');
  const plan = document.getElementById('wl-plan');
  if (!form) return;
  const show = (n) => {
    if (typeof n !== 'number') return;
    countEl.textContent = n.toLocaleString('en-US');
    countEl.dataset.count = String(n);
    label.textContent = n === 1 ? 'person on the waitlist' : 'people on the waitlist';
  };
  fetch('/api/waitlist', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d) => show(d.count))
    .catch(() => { countEl.textContent = ''; label.textContent = 'Waitlist count unavailable right now'; });
  document.querySelectorAll('[data-plan]').forEach((a) => a.addEventListener('click', () => {
    plan.value = a.dataset.plan;
    setTimeout(() => document.getElementById('wl-email').focus({ preventScroll: true }), 300);
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!email || !form.email.checkValidity()) { msg.textContent = 'Enter a work email.'; form.email.focus(); return; }
    const btn = form.querySelector('button');
    btn.disabled = true; msg.textContent = 'Joining…';
    try {
      const r = await fetch('/api/waitlist', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, plan: form.plan.value, company: form.company.value }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || 'Could not join right now. Try again.');
      show(d.count);
      msg.textContent = d.already ? 'You are already on the waitlist.' : "You're on the waitlist.";
      form.reset(); plan.value = 'pro';
    } catch (err) {
      msg.textContent = err.message;
    } finally { btn.disabled = false; }
  });
})();
