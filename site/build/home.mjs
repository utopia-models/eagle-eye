// Builds site/index.html from OpenCode's vendored homepage with Eagle Eye's words (fleet#19270, Task 2).
// Port of the `ours` branch of docs/superpowers/specs/2026-12-28-eagleeye-site/refs/full.js, done at build
// time: OpenCode's markup, classes and client script stay; only words, links, logos and pictures change.
// Run from the repo root:  node site/build/home.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createHash } from 'node:crypto';
import { parseHTML } from 'linkedom';
import { art } from './art.mjs';
import { faceMarkup, patchModule } from './face.mjs';
import { T, tools, soonModels, soonTools, worksWith, install, links } from './strings.mjs';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(site, 'vendor/opencode/index.html'), 'utf8');
const facts = JSON.parse(fs.readFileSync(path.join(site, 'build/facts.json'), 'utf8'));
const claims = JSON.parse(fs.readFileSync(path.join(site, 'build/claims.json'), 'utf8'));
const { document } = parseHTML(src);
// ?v=<content hash> so an edited stylesheet reaches returning visitors (assets are cached for a week).
const version = (f) => createHash('sha256').update(fs.readFileSync(path.join(site, f))).digest('hex').slice(0, 8);

const q = (s, r = document) => [...r.querySelectorAll(s)];
const one = (s, r = document) => { const e = r.querySelector(s); if (!e) throw new Error(`home.mjs: missing ${s}`); return e; };
const NAME = 'Eagle Eye';
const TITLE = 'Eagle Eye, the #1 networking machine';
const DESCRIPTION = 'Eagle Eye is an open source networking machine: agents on proven playbooks meet the right people without the manual work.';
const PROVIDERS = '/vendor/opencode/logos/providers/';
const SOON = '<span data-ee="soon">soon</span>';
const external = '<span data-slot="sr-only"> (opens in a new tab)</span>';
const floor10 = (n) => Math.floor(n / 10) * 10;
const isSoon = (id) => claims[id] && claims[id].ok === false;
// Mark an element as the item for one or more claims (claims.json); a failing claim gets the "soon" tag in `where`.
function claim(el, ids, where = el) {
  el.setAttribute('data-claim', ids.join(' '));
  if (ids.some(isSoon) && !where.querySelector('[data-ee=soon]')) where.insertAdjacentHTML('beforeend', ` ${SOON}`);
}

// ---- head (R15): our title, preview, icons; nothing that names or loads OpenCode.
document.title = TITLE;
const head = document.head;
for (const n of [...head.childNodes]) if (n.nodeType === 8) n.remove();
q('link[rel=alternate], link[rel=canonical], link[rel=describedby], link[rel=preload][as=image], link[rel=icon], link[rel="shortcut icon"], link[rel=apple-touch-icon], link[rel=manifest]', head).forEach((e) => e.remove());
q('meta[property^="og:"], meta[name^="twitter:"], meta[name=description], meta[name=apple-mobile-web-app-title]', head).forEach((e) => e.remove());
q('script[type="application/ld+json"], script[type=speculationrules]').forEach((e) => e.remove());
const ld = [
  { '@context': 'https://schema.org', '@type': 'Organization', '@id': 'https://utopiamodels.ai/#organization', name: 'Utopia Models', url: links.utopia, sameAs: ['https://github.com/utopia-models'] },
  { '@context': 'https://schema.org', '@type': 'WebSite', '@id': 'https://eagleeye.sh/#website', name: NAME, url: 'https://eagleeye.sh/', inLanguage: 'en', publisher: { '@id': 'https://utopiamodels.ai/#organization' } },
  { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: NAME, description: DESCRIPTION, url: 'https://eagleeye.sh/', applicationCategory: 'BusinessApplication', operatingSystem: 'Web, macOS, Windows, Linux', license: 'https://www.apache.org/licenses/LICENSE-2.0', offers: [{ '@type': 'Offer', price: '0', priceCurrency: 'USD', name: 'Free' }, { '@type': 'Offer', price: '23', priceCurrency: 'USD', name: 'Pro' }], publisher: { '@id': 'https://utopiamodels.ai/#organization' } },
];
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
one('title', head).insertAdjacentHTML('afterend', [
  '<link rel="canonical" href="https://eagleeye.sh/">',
  `<meta name="description" content="${attr(DESCRIPTION)}">`,
  '<meta property="og:url" content="https://eagleeye.sh/">', '<meta property="og:type" content="website">',
  `<meta property="og:site_name" content="${NAME}">`, '<meta property="og:locale" content="en_US">',
  `<meta property="og:title" content="${TITLE}">`, `<meta property="og:description" content="${attr(DESCRIPTION)}">`,
  '<meta property="og:image" content="https://eagleeye.sh/assets/og.png">', '<meta property="og:image:type" content="image/png">',
  '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
  `<meta property="og:image:alt" content="${TITLE}">`,
  '<meta name="twitter:card" content="summary_large_image">', `<meta name="twitter:title" content="${TITLE}">`,
  `<meta name="twitter:description" content="${attr(DESCRIPTION)}">`, '<meta name="twitter:image" content="https://eagleeye.sh/assets/og.png">',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg">', '<link rel="icon" type="image/png" href="/favicon-64.png" sizes="64x64">',
  '<link rel="shortcut icon" href="/favicon.ico">', '<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png">',
  '<link rel="manifest" href="/manifest.webmanifest">', `<meta name="apple-mobile-web-app-title" content="${NAME}">`,
  `<link rel="stylesheet" href="/assets/home-art.css?v=${version('assets/home-art.css')}">`,
  // The few things OpenCode's page has no class for: the "soon" tag (R9), the Works-with names and the tool names, as refs/full.js drew them.
  `<style id="ee-home">
[data-ee=soon]{font:400 11px/1 OpenMono,monospace;color:var(--text-weak);margin-inline-start:6px;vertical-align:middle;letter-spacing:0;text-transform:none}
[data-component=tools]>li{position:relative}
[data-component=tools]>li>[data-ee=soon]{position:absolute;right:8px;top:7px;margin:0}
[data-ee=work]{display:inline-flex;align-items:center;gap:8px;font:500 17px/1 Inter,sans-serif;opacity:.62;white-space:nowrap;color:var(--text-strong,currentColor)}
[data-ee=work] [data-ee=mark]{inline-size:20px;block-size:20px;display:block;background:currentColor;-webkit-mask:var(--logo) center/contain no-repeat;mask:var(--logo) center/contain no-repeat}
[data-ee=tool]{font:600 18px/1 Inter,sans-serif;letter-spacing:-.02em;color:var(--text);white-space:nowrap}
@media (max-width:40rem){[data-component=logo-wall]:not([data-ee]) [data-slot=slot]:nth-child(n+4){display:none}}
[data-site] [data-component=announcement][data-style=chip]{grid-template-rows:1fr;opacity:1;visibility:visible}
@media (width<=60rem){[data-site][data-home-announcement=on] [data-component=announcement]:is([data-style=text],[data-style=chip]){margin-top:-2rem}}
[data-section=logos] [data-slot=logos]{display:flex!important;justify-content:space-between;align-items:stretch}
[data-section=logos] [data-slot=logos]>[data-slot=slot]:nth-child(n){position:relative;inset:auto;width:auto;min-height:var(--logo-row,100%)}
[data-section=logos] [data-slot=logos]>[data-slot=slot]:empty{display:none}
[data-section=logos] [data-slot=slot]>[data-slot=brand]{position:static;height:100%}
[data-site] [data-component=wordmark] svg[data-slot=face] [data-slot=stage]>[data-slot=letter][data-letter]{transform:translate(calc(var(--ee-dx,0) * 1px),var(--lift,0px))}
@media (width<=40rem){[data-site] [data-component=wordmark] svg[data-slot=face][data-slot]{aspect-ratio:234/48}[data-site] [data-component=wordmark] svg[data-slot=face] [data-slot=stage][data-slot]{transform:none}}
[data-site] button[data-slot=orb]{display:none!important}
</style>`,
  ...ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`),
].join('\n'));
for (const n of [...document.body.childNodes]) if (n.nodeType === 8) n.remove();

// ---- words: the T table, on every text node outside script and style (refs/full.js).
const walk = (n, out) => { for (const c of n.childNodes) { if (c.nodeType === 3) out.push(c); else if (c.nodeType === 1 && !['SCRIPT', 'STYLE'].includes(c.tagName)) walk(c, out); } return out; };
for (const n of walk(document.body, [])) {
  const t = n.textContent.trim();
  if (!t) continue;
  const sec = n.parentElement.closest('[data-section]')?.getAttribute('data-section');
  const hit = T.find(([a, , s]) => a === t && (!s || s === sec));
  if (hit) n.textContent = n.textContent.replace(t, hit[1]);
}

// ---- site root: the announcement is on (R2), as on opencode.ai.
const root = one('[data-site]');
root.setAttribute('data-home-announcement', 'on');
const chevron = '<svg data-slot="chevron-right" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.5 2.5L6 5L3.5 7.5" stroke="currentColor" stroke-width="1" stroke-linecap="square" /></svg>';
one('[data-section=hero]').insertAdjacentHTML('beforebegin',
  `<aside data-component="announcement" data-style="chip" aria-label="New in ${NAME}"><div data-slot="clip"><p data-slot="line"><span data-slot="new">New</span> <span><a href="${links.pricing}"><span data-slot="full">Use your Anthropic or OpenAI key in Eagle Eye. Learn more</span><span data-slot="phone">Bring your own AI key to Eagle Eye</span>${chevron}</a></span></p></div></aside>`);

// ---- corner logo (R7): the wing; the GitHub mark goes to our repository.
q('[data-slot=logo][data-nav-logo]').forEach((a) => {
  a.setAttribute('aria-label', `${NAME} Home`); a.setAttribute('title', `${NAME} Home`);
  a.removeAttribute('aria-haspopup'); a.removeAttribute('aria-expanded');
  one('svg', a).outerHTML = '<img src="/assets/wing.svg" alt="" width="33" height="25" style="width:33px;height:25px;max-width:none;display:block">';
});
q('[data-component=github-link]').forEach((a) => { a.setAttribute('href', links.repo); a.setAttribute('aria-label', `${NAME} on GitHub`); });

// ---- menu (R12).
const nav = { docs: links.docs, products: links.product, data: links.data, console: links.console, models: links.playbooks, subscriptions: links.pricing, enterprise: links.fullService, changelog: links.changelog, github: links.repo };
q('li[data-nav-id]').forEach((li) => { const h = nav[li.getAttribute('data-nav-id')]; if (h) one('a', li).setAttribute('href', h); });
q('[data-sheet=language]').forEach((e) => e.remove());

// ---- the four cards: our art in the media slot (R5, R7), our links and menus.
const cards = q('[data-component=product-card]');
const cardHref = [links.app, links.selfHost, links.docs, links.adapters];
cards.forEach((c, i) => {
  const m = one('[data-slot=media]', c);
  q('video,picture,img', m).forEach((e) => e.remove());
  ['data-product', 'data-hero-light', 'data-hero-dark'].forEach((a) => m.removeAttribute(a));
  m.setAttribute('href', cardHref[i]);
  m.insertAdjacentHTML('afterbegin', art()[i]);
  one('h3 a', c).setAttribute('href', cardHref[i]);
});
const [desk, term, mobile, api] = cards;
one('[data-slot=media]', api).setAttribute('aria-label', 'API');
// Desktop: one button to the hosted app, OpenCode's single site-button (as on the API card).
one('[data-component=site-split]', desk).outerHTML = `<a href="${links.app}" data-component="site-button">Open Eagle Eye</a>`;
q('[data-component=sheet]', desk).forEach((e) => e.remove());
// Terminal: the one install command (R12b).
const copyRow = (slot) => `<button type="button" data-slot="${slot}" role="${slot === 'install' ? 'menuitem' : ''}" data-funnel-copy="terminal" data-funnel-method="curl"><span data-slot="method">curl</span><span data-slot="command">${install}</span><span data-slot="status" aria-live="polite">${slot === 'install' ? '<span data-slot="idle" aria-hidden="false">Copy</span><span data-slot="done" aria-hidden="true">Copied</span>' : 'Copy'}</span></button>`.replace(' role=""', '');
one('[data-slot=menu]', term).innerHTML = copyRow('install');
one('[data-component=sheet] ul', term).innerHTML = `<li>${copyRow('row')}</li>`;
claim(term, ['one-line-install'], one('h3', term));
// Mobile: Android and iPhone, both "Coming soon" until R18 passes (R16).
const [appleSvg, playSvg] = q('[data-slot=menu] [data-slot=store] svg', mobile).map((s) => s.outerHTML);
const stores = (slot) => [[playSvg, 'Android'], [appleSvg, 'iPhone']].map(([svg, label]) => `<a data-slot="${slot}"${slot === 'store' ? ' role="menuitem"' : ''} aria-disabled="true" data-claim="${label === 'Android' ? 'android' : 'iphone'}">${svg}<span data-slot="label">${label}</span><span data-slot="status">Coming soon</span></a>`);
one('[data-slot=menu]', mobile).innerHTML = stores('store').join('');
one('[data-component=sheet] ul', mobile).innerHTML = stores('row').map((r) => `<li>${r}</li>`).join('');
claim(mobile, ['android'], one('h3', mobile));
claim(api, ['api-card']);
one('a[data-component=site-button]', api).setAttribute('href', links.adapters);

// ---- logo strip (R9): "Works with". OpenCode's logo motion refills the first logo-wall on the page with its
// customer logos, so a hidden empty copy goes first for it, and ours stays as built.
const wall = one('[data-component=logo-wall]');
wall.insertAdjacentHTML('beforebegin', '<div data-component="logo-wall" data-ee="decoy" data-kind="companies" hidden style="display:none" aria-hidden="true"><div data-slot="row"><span data-slot="probe"></span><div data-slot="logos"></div></div></div>');
wall.setAttribute('aria-label', `Works with: ${worksWith.join(', ')}`);
const label = one('[data-slot=label]', wall);
q('[data-slot=long], [data-slot=short]', label).forEach((e) => { e.textContent = 'Works with'; });
const logo = { Anthropic: `${PROVIDERS}anthropic.svg`, OpenAI: `${PROVIDERS}openai.svg`, Google: `${PROVIDERS}google.svg`, LinkedIn: '/assets/linkedin.svg' };
const slots = q('[data-slot=slot]', wall);
slots.forEach((s, i) => {
  if (i >= worksWith.length) { s.innerHTML = ''; return; }
  const n = worksWith[i];
  s.innerHTML = `<span data-slot="brand"><span data-ee="work"><span data-ee="mark" style="--logo:url(${logo[n]})"></span>${n}</span></span>`;
});

// ---- What is (R12a); the feature items carry their claims.
const what = one('[data-section=what]');
one('[data-slot=lead] a', what).setAttribute('href', links.docs);
const featureClaims = [[], ['android', 'one-line-install'], ['multi-agent'], ['adapters'], ['connected-inbox'], ['agents-own-key'], ['playbooks-markdown'], ['follow-ups'], ['pause-and-cap'], ['stop-on-reply']];
const featureHref = [links.docs, links.docs, links.docs, links.adapters, links.docs, links.docs, links.playbooks, links.docs, links.docs, links.docs];
q('#home-features > li', what).forEach((li, i) => {
  one('a', li).setAttribute('href', featureHref[i]);
  if (featureClaims[i].length) claim(li, featureClaims[i], one('strong', li));
});
q('[data-slot=accordion] > li', what).forEach((li, i) => {
  if (featureClaims[i].length) claim(li, featureClaims[i], one('[data-slot=faq-question-text]', li));
});

// ---- Get started (R12a, R12b).
const gs = one('[data-section=getStarted]');
const gsLead = q('[data-slot=lead] a', gs);
[links.selfHost, links.selfHost, links.pricing, links.pricing].forEach((h, i) => gsLead[i].setAttribute('href', h));
const steps = q('ol[data-slot=steps] > li', gs);
const split = one('[data-component=site-split]', steps[0]);
const main = one('a[data-component=site-button]', split);
main.removeAttribute('data-desktop-download'); main.setAttribute('href', links.app);
one('[data-slot=split-toggle]', split).setAttribute('aria-label', 'More ways to install');
const menu = one('[data-slot=menu]', split);
menu.setAttribute('aria-label', 'Install');
const termSoon = isSoon('one-line-install') ? ` ${SOON}` : '';
menu.innerHTML = `<a href="${links.app}" data-slot="store" role="menuitem"><span data-slot="label">Browser</span></a>`
  + copyRow('install').replace('<span data-slot="method">curl</span>', `<span data-slot="method">Terminal${termSoon}</span>`).replace('data-funnel-copy', 'data-claim="one-line-install" data-funnel-copy')
  + `<a data-slot="store" role="menuitem" aria-disabled="true" data-claim="android"><span data-slot="label">Android</span><span data-slot="status">Coming soon</span></a>`;
const sheet = one('[data-component=sheet]', steps[0]);
sheet.setAttribute('aria-label', 'Install');
one('[data-slot=grabber]', sheet).setAttribute('aria-label', 'Install');
one('ul', sheet).innerHTML = `<li><a href="${links.app}" data-slot="row"><span data-slot="label">Browser</span></a></li>`
  + `<li>${copyRow('row').replace('<span data-slot="method">curl</span>', `<span data-slot="method">Terminal${termSoon}</span>`)}</li>`
  + '<li><a data-slot="row" aria-disabled="true"><span data-slot="label">Android</span><span data-slot="status">Coming soon</span></a></li>';
one('a[data-slot=more]', steps[1]).setAttribute('href', links.selfHost);
claim(steps[1], ['free-self-host', 'no-account-needed'], one('h3', steps[1]));
one('a[data-slot=more]', steps[2]).setAttribute('href', links.pricing);
claim(steps[2], ['pro-price'], one('h3', steps[2]));

// ---- Bring your own key (R9): Anthropic and OpenAI plain, the planned models with "soon".
const by = one('[data-section=byos]');
one('[data-slot=lead] a', by).setAttribute('href', links.pricing);
const models = [['anthropic', 'Anthropic'], ['openai', 'OpenAI'], ['google', 'Google'], ['xai', 'xAI'], ['deepseek', 'DeepSeek'], ['mistral', 'Mistral'], ['moonshotai', 'Moonshot AI'], ['meta', 'Meta']];
const byUl = one('ul[data-component=tools]', by);
byUl.setAttribute('aria-label', `Model providers in ${NAME}`);
q(':scope > li', byUl).forEach((li, i) => {
  if (i >= models.length) return li.remove();
  const [id, name] = models[i];
  const icon = one('[data-slot=icon]', li);
  icon.setAttribute('style', `--logo:url(${PROVIDERS}${id}.svg)`); icon.setAttribute('aria-label', name);
  if (soonModels.includes(id)) li.insertAdjacentHTML('beforeend', SOON);
});

// ---- Bring your own tools (R9): our tools plain, the planned connectors with "soon".
const tg = one('[data-section=tools]');
const tLead = q('[data-slot=lead] a', tg);
[links.docs, links.adapters, links.playbooks].forEach((h, i) => tLead[i].setAttribute('href', h));
const tUl = one('ul[data-component=tools]', tg);
tUl.setAttribute('aria-label', `Services ${NAME} connects to`);
const tl = q(':scope > li', tUl);
const byName = Object.fromEntries(tl.map((li) => [one('[data-slot=name]', li).textContent.trim(), li]));
const named = (li, name) => { one('[data-slot=mark]', li).innerHTML = `<span data-ee="tool">${name}</span>`; return li; };
// A planned connector keeps OpenCode's wordmark where its page has one; Calendar has none, so it is drawn as our tools are.
const planned = soonTools.map((n) => { const e = byName[n] ? byName[n].cloneNode(true) : named(tl[0].cloneNode(true), n); e.insertAdjacentHTML('beforeend', SOON); return e; });
tl.forEach((li, i) => { if (i < tools.length) named(li, tools[i]); else li.remove(); });
planned.forEach((e) => tUl.append(e));

// ---- Open source (R11): the kit and tool numbers from facts.json, our licence, no faces.
const os = one('[data-section=openSource]');
one('[data-slot=lead]', os).innerHTML = `With over <strong>${floor10(facts.kit)}</strong> playbook sources and <strong>${facts.tools}</strong> tools that connect today, Eagle Eye is built in the open so anyone can network without the manual work.`;
const reels = (v) => [...String(v)].map((ch) => (/\d/.test(ch) ? `<span data-slot="reel"><span data-slot="strip"><span>${ch}</span></span></span>` : `<span>${ch}</span>`)).join('');
const stats = [[facts.kit, 'Playbook sources', ''], ['$0', 'To self-host', 'zero-dollar'], [facts.tools, 'Tools that connect', '']];
q('dl[data-component=stats] > div', os).forEach((d, i) => {
  const [v, l, c] = stats[i];
  one('dt', d).textContent = l;
  const s = one('[data-component=slot-stat]', d);
  s.setAttribute('aria-label', String(v)); s.innerHTML = reels(v);
  if (c === 'zero-dollar') claim(d, [c]);
});
q('[data-slot=people]', os).forEach((e) => e.remove());
q('[data-component=oss-proof] > h3[data-slot=sr-only]', os).forEach((e) => e.remove());
one('[data-slot=licence]', os).innerHTML = `<a href="${links.licence}" target="_blank" rel="noopener">Apache-2.0 licensed${external}</a>. Built in the open by <a href="${links.utopia}" target="_blank" rel="noopener">Utopia Models${external}</a>.`;
const [star, contribute] = q('[data-slot=actions] > a', os);
star.setAttribute('href', links.repo);
q('[data-slot=count]', star).forEach((e) => e.remove());
q('[data-slot=sr-only]', star).forEach((e) => { if (/stars/.test(e.textContent)) e.remove(); });
claim(star, ['star-button']);
contribute.setAttribute('href', links.contributing);

// ---- dark box.
const box = one('[data-section=console]');
one('a[data-component=site-button]', box).setAttribute('href', links.app);
claim(one('[data-slot=copy] p', box), ['no-lead-cap']);

// ---- footer (R12b): our links, our lettering; no language picker, status or Markdown view.
const foot = one('[data-component=site-footer]');
const footHref = [links.issues, links.changelog, links.resourceKit, links.brand, links.legal];
q('[data-component=secondary-nav] li', foot).forEach((li) => {
  if (li.getAttribute('data-slot') === 'language' || li.querySelector('[data-component=status]')) return li.remove();
});
const footLinks = q('[data-component=secondary-nav] li > a', foot);
if (footLinks.length !== footHref.length) throw new Error(`home.mjs: footer has ${footLinks.length} links, expected ${footHref.length}`);
footLinks.forEach((a, i) => a.setAttribute('href', footHref[i]));
// OpenCode's Markdown view (site/client/footer.ts) has no use here; the theme switch stays (R4).
q('[data-slot=footer-controls] a[data-funnel^="markdown-view"]', foot).forEach((e) => e.remove());
one('[data-slot=copyright]', foot).innerHTML = `<bdi dir="ltr">©2026 <a href="${links.utopia}" aria-label="Utopia Models">Utopia Models</a></bdi>`;
// The draggable letters (R4): OpenCode's face with our glyphs, and its data module given the same shapes.
one('[data-component=wordmark] svg[data-slot=face]', foot).outerHTML = faceMarkup();
const assets = path.join(site, 'vendor/opencode/_build/assets');
const dataModule = fs.readdirSync(assets).filter((f) => /^wordmark-.*\.js$/.test(f)).find((f) => /var t=\[\{kind:/.test(fs.readFileSync(path.join(assets, f), 'utf8')));
if (!dataModule) throw new Error('home.mjs: wordmark data module not found');
fs.writeFileSync(path.join(assets, dataModule), patchModule(fs.readFileSync(path.join(assets, dataModule), 'utf8')));
q('[data-component=letters-bar]').forEach((e) => e.remove());

// ---- write.
const out = `<!DOCTYPE html>\n<!-- GENERATED by site/build/home.mjs from site/vendor/opencode/index.html. Do not edit here. -->\n${document.documentElement.outerHTML}\n`;
fs.writeFileSync(path.join(site, 'index.html'), out);
console.log(`home: wrote site/index.html (${out.length} bytes)`);
