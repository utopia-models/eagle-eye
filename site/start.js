// eagleeye.sh/start (UTO-15586, Tyler ask 9927): pick lead types + plan + email -> one waitlist row (product eagle-eye, source
// eagleeye.sh/start, leads, plan, intent self-serve) in the site-worker Durable Object; then the setup-call link with the picks on it.
// The two "book a call" buttons record the intent (buy-leads / custom-system) when an email is filled in, then open the booking page.
(() => {
  const form = document.getElementById('start-form');
  if (!form) return;
  const msg = document.getElementById('st-msg');
  const next = document.getElementById('st-next');
  const call = document.getElementById('st-call');
  const q = new URLSearchParams(location.search);
  if (['free', 'pro', 'team'].includes(q.get('plan'))) form.querySelector(`input[name=plan][value=${q.get('plan')}]`).checked = true;
  if (q.get('leads')) {
    const want = q.get('leads').split(',');
    form.querySelectorAll('input[name=leads]').forEach((c) => { c.checked = want.includes(c.value); });
  }
  const picks = () => [...form.querySelectorAll('input[name=leads]:checked')].map((c) => c.value);
  const plan = () => (form.querySelector('input[name=plan]:checked') || {}).value || 'pro';
  const save = (intent) => fetch('/api/waitlist', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: form.email.value.trim(), product: 'eagle-eye', source: 'eagleeye.sh/start', plan: plan(), leads: picks(), intent, company: form.company.value }),
  }).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) throw new Error(d.error || 'Could not save right now. Try again.'); return d; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!picks().length) { msg.textContent = 'Pick at least one lead type.'; document.getElementById('st-leads').scrollIntoView({ behavior: 'smooth' }); return; }
    if (!form.email.value.trim() || !form.email.checkValidity()) { msg.textContent = 'Enter a work email.'; form.email.focus(); return; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; msg.textContent = 'Saving…';
    try {
      const d = await save('self-serve');
      msg.textContent = d.already ? 'Updated: your workspace is set to these lead types and this plan.' : 'Your workspace is reserved with these lead types.';
      call.href = `https://utopiamodels.ai/call?c=eagle-eye-onboarding&plan=${plan()}&leads=${picks().join(',')}`;
      next.hidden = false;
    } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
  });

  document.querySelectorAll('.band [data-intent]').forEach((a) => a.addEventListener('click', (e) => {
    if (!form.email.value.trim() || !form.email.checkValidity()) return;   // no email yet: just open the booking page
    e.preventDefault();
    save(a.dataset.intent).catch(() => {}).finally(() => { location.href = a.href; });
  }));
})();
