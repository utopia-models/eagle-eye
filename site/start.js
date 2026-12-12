// eagleeye.sh/start (UTO-15583, Tyler ask 9930): pick lead kinds, sign in with an email and a plan, pay, book a call with Utopia.
// The signup posts to /api/waitlist (source start, leads = the picked kinds; site-worker stores them on the row). /start/config.json
// gives the plan's Stripe Payment Link when one is set; without it the page says the checkout opens with the hosted cloud.
(() => {
  const form = document.getElementById('st-form');
  if (!form) return;
  const msg = document.getElementById('st-msg');
  const pay = document.getElementById('st-pay');
  const payLink = document.getElementById('st-pay-link');
  const call = document.getElementById('st-call');
  let cfg = { checkout: {}, call: call.href };
  fetch('/start/config.json', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((d) => { cfg = d; }).catch(() => {});
  const picked = () => [...form.querySelectorAll('input[name="leads"]:checked')].map((i) => i.value);
  const callUrl = (email) => {
    const u = new URL(cfg.call || call.href);
    if (email) u.searchParams.set('email', email);
    const k = picked();
    if (k.length) u.searchParams.set('leads', k.join(','));
    return u.href;
  };
  form.addEventListener('change', () => { call.href = callUrl(form.email.value.trim()); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!picked().length) { msg.textContent = 'Pick at least one kind of lead.'; return; }
    if (!email || !form.email.checkValidity()) { msg.textContent = 'Enter a work email.'; form.email.focus(); return; }
    const btn = document.getElementById('st-go');
    btn.disabled = true; msg.textContent = 'Signing you in…';
    try {
      const r = await fetch('/api/waitlist', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, plan: form.plan.value, product: 'eagle-eye', source: 'start', leads: picked(), company: form.company.value }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || 'Could not sign you in right now. Try again.');
      call.href = callUrl(email);
      const link = (cfg.checkout || {})[form.plan.value];
      if (link) {
        const u = new URL(link);
        u.searchParams.set('prefilled_email', email);
        payLink.href = u.href; pay.hidden = false;
        msg.textContent = 'Your Eagle Eye is reserved with the leads you picked. Pay to open it, then book your call.';
      } else {
        pay.hidden = true;
        msg.textContent = 'Your Eagle Eye is reserved with the leads you picked. Checkout opens with the hosted cloud; book your call now and we set it up with you.';
      }
      document.getElementById('s3').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      msg.textContent = err.message;
    } finally { btn.disabled = false; }
  });
})();
