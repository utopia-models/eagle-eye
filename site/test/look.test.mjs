// The eagleeye.sh look (fleet#19270): OpenCode's page and shell with our words, on every page of the site.
// Run from the repo root:  node --test site/test/look.test.mjs   (uses the box's Playwright webkit)
// SHOTS=<dir> also writes site-desktop.png (1440), site-iphone.png (iPhone 15), pricing-1440.png and pricing-390.png.
// Pages are served the way the Worker serves them: / -> index.html, extensionless -> .html, a trailing slash -> index.html.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url'; import test from 'node:test';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '/srv/ms-playwright';
const { webkit, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/srv/playwright-mcp/node_modules/playwright');
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', mp4: 'video/mp4', woff2: 'font/woff2', json: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain' };
const server = http.createServer((req, res) => {
  let p = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.endsWith('/')) p += 'index.html'; else if (!path.extname(p)) p += '.html';
  if (!p.startsWith(site) || !fs.existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p).slice(1)] || 'application/octet-stream' }).end(fs.readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await webkit.launch();
test.after(async () => { await browser.close(); server.close(); });

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { ...devices['iPhone 15'] };
// Pages that take the shell (R13). /demo/ is the demo app's outer page (fleet#19109).
const PAGES = ['/docs', '/open', '/pricing', '/self-host', '/start', '/live', '/privacy', '/terms', '/acceptable-use', '/leads', '/accounts', '/demo/'];

async function open(options, url, { log } = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [], requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  // the leads/accounts pages read live data from the Worker; serve an empty list so they render offline
  await page.route(/\/(leads|accounts)\/data\.json/, (r) => r.fulfill({ json: { view: 'needs', totals: {}, rows: [], total: 0, at: '2026-12-28T00:00:00Z' } }));
  await page.goto(base + url, { waitUntil: 'networkidle' });
  if (log) Object.assign(log, { errors, requests });
  return { page, context };
}
const hrefs = (page, sel) => page.$$eval(sel, (as) => as.map((a) => a.getAttribute('href')));

test('page background is OpenCode white', async () => {
  const { page, context } = await open(DESKTOP, '/');
  assert.equal(await page.$eval('[data-site]', (e) => getComputedStyle(e).backgroundColor), 'rgb(251, 251, 251)');
  await context.close();
});

test('sections in R2 order', async () => {
  const { page, context } = await open(DESKTOP, '/');
  const order = await page.$$eval('main section[data-section]', (els) => els
    .filter((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none' && !e.hidden)
    .map((e) => [e.dataset.section, e.getBoundingClientRect().top + scrollY]).sort((a, b) => a[1] - b[1]).map(([s]) => s));
  assert.deepEqual(order, ['hero', 'products', 'logos', 'what', 'getStarted', 'byos', 'tools', 'openSource', 'console']);
  const top = await page.$eval('header[data-component=sidebar] img', (i) => i.getAttribute('src'));
  assert.equal(top, '/assets/wing.svg', 'corner logo is the wing (R7)');
  await context.close();
});

test('homepage loads with no console error and no OpenCode request', async () => {
  const log = {};
  const { context } = await open(DESKTOP, '/', { log });
  assert.deepEqual(log.errors, []);
  assert.deepEqual(log.requests.filter((u) => /opencode\.ai|opncd|anoma\.ly/i.test(new URL(u).host)), []);
  assert.deepEqual(log.requests.filter((u) => /\/logos\/companies\//.test(u)), [], 'no customer logos (R6)');
  await context.close();
});

test('works-with strip shows exactly our four names after the script runs', async () => {
  const { page, context } = await open(DESKTOP, '/');
  await page.waitForTimeout(500);
  const strips = await page.$$eval('section[data-section=logos]', (els) => els
    .filter((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none')
    .map((e) => [...e.querySelectorAll('[data-slot=slot]')].map((s) => s.textContent.trim()).filter(Boolean)));
  assert.equal(strips.length, 1, 'one visible strip');
  assert.deepEqual(strips[0], ['Anthropic', 'OpenAI', 'Google', 'LinkedIn']);
  await context.close();
});

test('Install menu offers Browser, Terminal, Android; copy says Copied', async () => {
  const { page, context } = await open({ ...DESKTOP, permissions: [] }, '/');
  const toggle = page.locator('section[data-section=getStarted] [data-slot=split-toggle]');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  const menu = page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`);
  await menu.waitFor({ state: 'visible' });
  const items = (await menu.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].replace(/\s*soon$/, '').trim());
  assert.deepEqual(items, ['Browser', 'Terminal', 'Android']);
  const install = menu.locator('[data-slot=install]');
  await install.click();
  // the Copied label fades in; wait for it rather than a fixed time
  await install.evaluate((e) => new Promise((ok, no) => { const t0 = Date.now(); (function tick() {
    const done = e.querySelector('[data-slot=done]');
    if (e.hasAttribute('data-copied') && getComputedStyle(done).opacity === '1') ok(); else if (Date.now() - t0 > 3000) no(new Error('Copied never showed')); else requestAnimationFrame(tick);
  })(); }));
  assert.equal(await install.getAttribute('data-copied'), '', 'the row is marked copied');
  assert.deepEqual(await install.evaluate((e) => [...e.querySelectorAll('[data-slot=status] > span')].filter((s) => getComputedStyle(s).opacity === '1').map((s) => s.textContent)), ['Copied']);
  await context.close();
});

test('cards scroll sideways with arrows', async () => {
  const { page, context } = await open({ viewport: { width: 1100, height: 900 } }, '/');
  const track = page.locator('section[data-section=products] [data-slot=track]').first();
  await track.scrollIntoViewIfNeeded();
  const x0 = await track.evaluate((t) => t.scrollLeft);
  const next = page.locator('[data-component=carousel-arrows] button').last();
  await next.click();
  await page.waitForTimeout(800);
  assert.ok(await track.evaluate((t) => t.scrollLeft) > x0, 'next arrow scrolls the cards');
  await context.close();
});

test('phone Download opens a bottom sheet with Android and iPhone "Coming soon"', async () => {
  const { page, context } = await open(PHONE, '/');
  const dl = page.locator('section[data-section=products] [aria-haspopup=menu]', { hasText: 'Download' });
  await dl.scrollIntoViewIfNeeded();
  await dl.tap();
  const sheet = page.locator(`[id="${await dl.getAttribute('aria-controls')}-sheet"]`);
  await sheet.waitFor({ state: 'visible' });
  const rows = (await sheet.locator('[data-slot=body] li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  assert.deepEqual(rows, ['Android Coming soon', 'iPhone Coming soon']);
  const box = await sheet.locator('[data-slot=panel]').boundingBox();
  assert.ok(box.y + box.height >= PHONE.viewport.height - 2, 'the sheet sits at the bottom');
  await context.close();
});

test('phone menu and accordion open', async () => {
  const { page, context } = await open(PHONE, '/');
  const toggle = page.locator('[data-component=menu-toggle]');
  await toggle.tap();
  await page.waitForTimeout(400);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(await page.locator('#site-menu nav[data-slot=panel] a', { hasText: 'Docs' }).isVisible(), 'menu shows Docs');
  await toggle.tap();
  await page.waitForTimeout(400);
  const row = page.locator('[data-component=phone-features] summary, [data-component=phone-features] button').first();
  await row.scrollIntoViewIfNeeded();
  await row.tap();
  await page.waitForTimeout(400);
  const opened = await page.$eval('[data-component=phone-features]', (e) => !!e.querySelector('details[open], [aria-expanded=true], [data-open]'));
  assert.ok(opened, 'an accordion row opens');
  await context.close();
});

test('footer letters drag', async () => {
  const { page, context } = await open(DESKTOP, '/');
  const face = page.locator('[data-component=wordmark] svg[data-slot=face]');
  assert.equal(await face.count(), 1, 'the draggable letters are there');
  await face.scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  const order = () => page.$$eval('[data-component=wordmark] [data-slot=letter]', (gs) => gs.map((g) => [g.getAttribute('aria-label')[0], g.getBoundingClientRect().x]).sort((a, b) => a[1] - b[1]).map(([c]) => c).join(''));
  assert.equal(await order(), 'eagleeye', 'the letters spell eagle eye');
  // Drag the first letter past the next two: OpenCode's drag code reorders them.
  const first = (await page.locator('[data-component=wordmark] [data-slot=letter][data-letter="0"]').boundingBox());
  const third = (await page.locator('[data-component=wordmark] [data-slot=letter][data-letter="2"]').boundingBox());
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(first.x + first.width / 2 + ((third.x + third.width * 0.8 - first.x) * i) / 12, first.y + first.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(1200);
  assert.notEqual(await order(), 'eagleeye', 'a dragged letter moves');
  await context.close();
});

test('theme switch toggles dark', async () => {
  const { page, context } = await open(DESKTOP, '/');
  const btn = page.locator('[data-component=theme-toggle] [data-slot=cycle]');
  for (let i = 0; i < 3 && (await page.$eval('[data-site]', (e) => e.dataset.theme)) !== 'dark'; i++) { await btn.click(); await page.waitForTimeout(100); }
  assert.equal(await page.$eval('[data-site]', (e) => e.dataset.theme), 'dark');
  await page.waitForTimeout(400);
  assert.equal(await page.$eval('[data-site]', (e) => getComputedStyle(e).backgroundColor), 'rgb(12, 12, 12)');
  await context.close();
});

test('reduced motion stills', async () => {
  const { page, context } = await open({ ...DESKTOP, reducedMotion: 'reduce' }, '/');
  await page.waitForTimeout(1500);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length);
  assert.equal(running, 0, 'no looping animation runs');
  const art = await page.$$eval('[data-card-art] animate, [data-card-art] animateTransform, [data-card-art] animateMotion', (els) => els.length);
  if (art) assert.equal(await page.$eval('[data-card-art]', (s) => s.animationsPaused?.() ?? true), true, 'card art SMIL paused');
  await context.close();
});

test('every other page has the same menu, footer, fonts and colours (R13)', async () => {
  const { page: home, context: hc } = await open(DESKTOP, '/');
  const menu = await hrefs(home, 'header[data-component=sidebar] nav a');
  const foot = await hrefs(home, 'footer[data-component=site-footer] nav a');
  await hc.close();
  for (const url of PAGES) {
    const log = {};
    const { page, context } = await open(DESKTOP, url, { log });
    assert.deepEqual(await hrefs(page, 'header[data-component=sidebar] nav a'), menu, `${url}: menu`);
    assert.deepEqual(await hrefs(page, 'footer[data-component=site-footer] nav a'), foot, `${url}: footer`);
    assert.equal(await page.locator('.rail, .eui-nav, footer.foot, .eui-footer').count(), 0, `${url}: no old frame`);
    assert.equal(await page.$eval('[data-site]', (e) => getComputedStyle(e).backgroundColor), 'rgb(251, 251, 251)', `${url}: OpenCode white`);
    assert.match(await page.$eval('main h1, main h2', (e) => getComputedStyle(e).fontFamily), /OpenMono|Inter/, `${url}: OpenCode fonts`);
    assert.ok((await page.$eval('main', (e) => e.innerText.trim().length)) > 100, `${url}: content kept`);
    assert.deepEqual(log.errors, [], `${url}: no console error`);
    assert.deepEqual(log.requests.filter((u) => /brand\.utopiamodels\.ai\/v1\/(eagle-)?tokens/.test(u)), [], `${url}: no ivory tokens`);
    await context.close();
  }
});

test('no horizontal scroll at 390', async () => {
  for (const url of ['/', ...PAGES]) {
    const { page, context } = await open(PHONE, url);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${url}: no sideways scroll`);
    await context.close();
  }
});

test('terms links privacy, acceptable use and the notices (R8)', () => {
  const terms = fs.readFileSync(path.join(site, 'terms.html'), 'utf8');
  for (const h of ['/privacy', '/acceptable-use', '/vendor/opencode/LICENSE.txt', '/vendor/opencode/OFL.txt']) assert.match(terms, new RegExp(`href="${h}"`), h);
  for (const f of ['vendor/opencode/LICENSE.txt', 'vendor/opencode/OFL.txt']) assert.ok(fs.existsSync(path.join(site, f)), f);
});

test('no customer logos ship (R6)', () => {
  assert.equal(fs.existsSync(path.join(site, 'vendor/opencode/logos/companies')), false);
  // OpenCode's untouched build (vendor/opencode/_build) still names the folder in its logo-strip module, and the source page
  // (vendor/opencode/index.html) is not served (.assetsignore); the homepage test above proves no such file is ever requested.
  const skip = (f) => ['test', 'build', 'vendor/opencode/_build', 'vendor/opencode/index.html'].includes(path.relative(site, f));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => skip(path.join(d, e.name)) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : /\.(html|css|js|mjs)$/.test(e.name) ? [path.join(d, e.name)] : []);
  for (const f of walk(site)) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /logos\/companies\//, path.relative(site, f));
});

test('preview picture (R15)', () => {
  const png = fs.readFileSync(path.join(site, 'assets/og.png'));
  assert.equal(png.readUInt32BE(16), 1200); assert.equal(png.readUInt32BE(20), 630);
  for (const url of PAGES) {
    const f = url.endsWith('/') ? `${url}index.html` : `${url}.html`;
    const html = fs.readFileSync(path.join(site, f), 'utf8');
    assert.match(html, /<meta property="og:image" content="https:\/\/eagleeye\.sh\/assets\/og\.png">/, `${url}: og:image`);
  }
});

test('demo app still renders sample rows only', async () => {
  const rows = JSON.parse(fs.readFileSync(path.join(site, 'demo/data.json'), 'utf8')).rows;
  for (const r of rows) assert.match(r.title, /^Sample /);
  const hits = [];
  const context = await browser.newContext(DESKTOP);
  const p = await context.newPage();
  p.on('request', (r) => hits.push(new URL(r.url()).pathname));
  await p.goto(base + '/demo/', { waitUntil: 'networkidle' });
  assert.ok(await p.locator('#rows tr').count() > 0, 'sample rows render');
  assert.deepEqual(hits.filter((h) => /data\.json$/.test(h)), ['/demo/data.json']);
  await context.close();
});

test('shots', { skip: !process.env.SHOTS }, async () => {
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  for (const [name, opts, url] of [['site-desktop', DESKTOP, '/'], ['site-iphone', PHONE, '/'], ['pricing-1440', DESKTOP, '/pricing'], ['pricing-390', PHONE, '/pricing']]) {
    const { page, context } = await open(opts, url);
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); } scrollTo(0, 0); });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
    await context.close();
  }
});
