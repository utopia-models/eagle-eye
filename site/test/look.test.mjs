// The Eagle family look on eagleeye.sh (fleet#18945): ivory page, bronze wing in the top bar, current product in a dark band.
// Run from the repo root:  node site/test/look.test.mjs
// The site links brand tokens live. BRAND_DIST=<brand clone>/packages/tokens/dist serves a local build instead.
// SHOTS=<dir> also writes site-desktop.png (1440) and site-iphone.png (iPhone 15). Uses the box's Playwright webkit.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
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
try {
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
