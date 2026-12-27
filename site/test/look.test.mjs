// The Eagle family look on eagleeye.sh (fleet#18945): ivory page, bronze wing in the top bar, current product in a dark band.
// Run from the repo root:  node site/test/look.test.mjs
// The site links brand tokens live. BRAND_DIST=<brand clone>/packages/tokens/dist serves a local build instead.
// SHOTS=<dir> also writes site-desktop.png (1440) and site-iphone.png (iPhone 15). Uses the box's Playwright webkit.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url'; import test from 'node:test';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '/srv/ms-playwright';
const { webkit, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/srv/playwright-mcp/node_modules/playwright');
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon', mp4: 'video/mp4', woff2: 'font/woff2', json: 'application/json', webmanifest: 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.endsWith('/')) p += 'index.html'; else if (!path.extname(p)) p += '.html';
  if (!p.startsWith(site) || !fs.existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p).slice(1)] || 'application/octet-stream' }).end(fs.readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await webkit.launch();
async function open(options, url) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  if (process.env.BRAND_DIST) await page.route(/brand\.utopiamodels\.ai\/v1\/(eagle-)?tokens\.css/, (route) =>
    route.fulfill({ contentType: 'text/css', path: path.join(process.env.BRAND_DIST, path.basename(new URL(route.request().url()).pathname)) }));
  await page.goto(base + url, { waitUntil: 'networkidle' });
  return page;
}
const pages = fs.readdirSync(site).filter((f) => f.endsWith('.html'));
// /demo/ is the current product (fleet#19109 D2): the Leads view on sample data, not the old wall screen.
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
const htmlFiles = (dir) => fs.readdirSync(path.join(site, dir), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? (d.name === 'test' ? [] : htmlFiles(path.join(dir, d.name))) : d.name.endsWith('.html') ? [path.join(dir, d.name)] : []);
test('demo is the current product', () => {
  const demo = read('demo/index.html');
  assert.match(demo, /<script[^>]+src="\/leads\.js"/, 'demo loads leads.js');
  assert.doesNotMatch(demo, /eagle-eye\.js|config\.js/, 'demo does not load the wall screen');
  assert.equal(fs.existsSync(path.join(site, 'demo/eagle-eye.js')), false, 'demo/eagle-eye.js is gone');
  assert.equal(fs.existsSync(path.join(site, 'demo/config.js')), false, 'demo/config.js is gone');
});
test('demo follows the device', () => {
  const demo = read('demo/index.html');
  for (const tag of ['html', 'body']) assert.doesNotMatch(demo.match(new RegExp(`<${tag}[^>]*>`))[0], /data-theme=/, `no data-theme on <${tag}>`);
  assert.match(read('index.html'), /<script src="\/site\.js"/, 'the home page theme script');
  assert.match(demo, /<script src="\/site\.js"/, 'demo loads the same script');
});
test('no legacy copy', () => {
  for (const f of htmlFiles('.')) {
    assert.doesNotMatch(read(f), /teleprompter/i, `${f}: teleprompter`);
    assert.doesNotMatch(read(f), /1080p wall/i, `${f}: 1080p wall`);
  }
});
test('sample data only', () => {
  const rows = JSON.parse(read('demo/data.json')).rows;
  assert.ok(rows.length >= 8, 'demo has rows');
  for (const r of rows) assert.match(r.title, /^Sample /, `not a sample lead: ${r.title}`);
});
try {
  // the demo renders sample rows from demo/data.json only, and follows the device
  for (const [scheme, want] of [['light', 'rgb(250, 247, 240)'], ['dark', 'rgb(14, 14, 16)']]) {
    const hits = [];
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const p = await context.newPage();
    p.on('request', (r) => hits.push(new URL(r.url()).pathname));
    await p.goto(base + '/demo/', { waitUntil: 'networkidle' });
    assert.ok(await p.locator('#rows tr').count() > 0, `demo ${scheme}: sample rows render`);
    assert.equal(await p.$eval('body', (e) => getComputedStyle(e).backgroundColor), want, `demo ${scheme}: page colour`);
    assert.deepEqual(hits.filter((h) => /data\.json$/.test(h)), ['/demo/data.json'], `demo ${scheme}: reads only demo/data.json`);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `demo ${scheme}: no sideways scroll`);
    await context.close();
  }
  // a dark device still gets the ivory public page
  const page = await open({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }, '/');
  const bg = (p, sel) => p.$eval(sel, (e) => getComputedStyle(e).backgroundColor);
  assert.equal(await bg(page, 'body'), 'rgb(250, 247, 240)', 'body is ivory');
  const logo = await page.$eval('.rail .logo img', (i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 }));
  assert.deepEqual(logo, { src: '/assets/wing.svg', ok: true }, 'top bar logo is the wing');
  assert.match(fs.readFileSync(path.join(site, 'assets/wing.svg'), 'utf8'), /fill="#6D5D2C"/i, 'the wing is bronze');
  assert.equal(await bg(page, '.demo-media'), 'rgb(14, 14, 16)', 'preview band is dark');
  assert.equal(await page.$eval('.demo-media img', (i) => i.complete && `${i.naturalWidth}x${i.naturalHeight}`), '1280x720', 'preview is a still of the current product');
  assert.equal(await page.locator('.demo-media video').count(), 0, 'the old demo video is gone from the band');
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /hunts/i, 'no Hunts on the page');
  await page.context().close();
  // every page: ivory, the wing, and no pale gold text on ivory (R2: pale gold only as fill)
  for (const f of pages) {
    const p = await open({ viewport: { width: 1440, height: 900 } }, '/' + f);
    assert.equal(await bg(p, 'body'), 'rgb(250, 247, 240)', `${f}: ivory`);
    assert.equal(await p.locator('header img[src="/assets/wing.svg"]').count(), 1, `${f}: wing`);
    const pale = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length
      && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && getComputedStyle(e).color === 'rgb(235, 226, 194)'
      && !e.closest('[data-theme="dark"]')).map((e) => e.tagName + ':' + e.textContent.trim().slice(0, 30)));
    assert.deepEqual(pale, [], `${f}: pale gold text on ivory`);
    // link span text meets AA on light (fleet#19180): the [n] in the nav and footer, as drawn (opacity included), 4.5:1
    const low = await p.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => c.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const bg = rgb(getComputedStyle(document.body).backgroundColor);
      return [...document.querySelectorAll('.rail nav a span:first-child, .foot-nav a span:first-child')].map((e) => {
        const alpha = Number(getComputedStyle(e).opacity);
        const fg = rgb(getComputedStyle(e).color).map((v, i) => v * alpha + bg[i] * (1 - alpha));
        const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
        return { text: e.parentElement.textContent.trim(), ratio: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100 };
      }).filter((r) => r.ratio < 4.5);
    });
    assert.deepEqual(low, [], `${f}: link span text meets AA on light`);
    await p.context().close();
  }
  // selected states read on ivory: bronze, not pale gold
  for (const [url, sel, prop] of [['/start.html', '.kind input', 'accentColor'], ['/leads.html', 'button.chip[aria-pressed="true"]', 'borderTopColor']]) {
    const p = await open({ viewport: { width: 1440, height: 900 } }, url);
    // no page renders a .kind radio today (the rule is kept for it), so put one there
    if (sel === '.kind input') await p.evaluate(() => document.querySelector('main').insertAdjacentHTML('beforeend', '<label class="kind"><input type="radio" checked></label>'));
    assert.equal(await p.locator(sel).first().evaluate((e, k) => getComputedStyle(e)[k], prop), 'rgb(109, 93, 44)', `${url} ${sel}: bronze`);
    await p.context().close();
  }
  // link previews carry the family images, not the old cached URLs
  for (const f of pages) assert.doesNotMatch(fs.readFileSync(path.join(site, f), 'utf8'), /og-(card|live)\.png\?v=(?!family1)/, `${f}: stale link preview`);
  if (process.env.SHOTS) {
    for (const [name, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['iphone', devices['iPhone 15']]]) {
      const p = await open(opts, '/');
      await p.screenshot({ path: path.join(process.env.SHOTS, `site-${name}.png`), fullPage: true });
      await p.context().close();
    }
  }
  console.log(`look: PASS (${pages.length} pages)`);
} catch (e) {
  console.error('look: FAIL', e.message); process.exitCode = 1;
} finally {
  await browser.close(); server.close();
}
