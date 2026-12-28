// Shell (fleet#19270 R13, R15): every other page on eagleeye.sh takes the homepage's menu, footer, fonts and colours.
// The shell is not redrawn: it is cut from the built site/index.html (OpenCode's page, Task 2) and wrapped around each page's own content.
// Run after the homepage build:  node site/build/home.mjs && node site/build/shell.mjs
// Idempotent: a page already in the shell keeps the content between its ee-page markers and only gets the shell refreshed.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createHash } from 'node:crypto';

const site = path.resolve(process.env.SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const PAGES = ['docs', 'open', 'pricing', 'self-host', 'start', 'live', 'privacy', 'terms', 'acceptable-use', 'leads', 'accounts', 'demo/index'];
const OG = 'https://eagleeye.sh/assets/og.png';
const OG_ALT = 'Eagle Eye, the #1 networking machine';
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
// ?v=<content hash> so an edited stylesheet reaches returning visitors (assets are cached for a week).
const PAGE_CSS_V = createHash('sha256').update(read('assets/page.css')).digest('hex').slice(0, 8);
const cut = (s, a, b, from = 0) => { const i = s.indexOf(a, from); const j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`shell: ${a} .. ${b} not found`); return [i, j]; };

// ---- the shell, from the built homepage ----
const home = read('index.html');
const homeHead = home.slice(home.indexOf('<head>') + 6, home.indexOf('</head>'));
const keep = (re) => { const m = homeHead.match(re); if (!m) throw new Error(`shell: ${re} not in index.html head`); return m[0]; };
const shellHead = [
  keep(/<link href="\/vendor\/opencode\/_build\/assets\/shell-[^"]+\.css" rel="stylesheet">/),
  keep(/<script type="module" src="\/vendor\/opencode\/_build\/assets\/entry-[^"]+\.js"><\/script>/),
  ...homeHead.match(/<meta name="(viewport|apple-mobile-web-app-status-bar-style|theme-color|color-scheme|apple-mobile-web-app-title)"[^>]*>/g),
  ...homeHead.match(/<link rel="preload"[^>]*as="font"[^>]*>/g),
  keep(/<style id="ee-home">[\s\S]*?<\/style>/),
].join('\n');
// the site icons; a page with its own icons (/live is Eagle Live) keeps those instead
const shellIcons = (homeHead.match(/<link rel="(icon|shortcut icon|apple-touch-icon|manifest)"[^>]*>/g) || []).join('\n');
// the old frame's page menus that pointed inside the site (R13): kept as an in-page list under the page's first section
const KEEP_MENU = ['docs', 'leads', 'accounts'];
const bodyOpen = home.indexOf('<body>');
const mainOpen = home.match(/<main data-component="content"[^>]*>/);
const prefix = home.slice(bodyOpen, home.indexOf(mainOpen[0]) + mainOpen[0].length)
  .replace('data-page="home"', 'data-page="ee-page"')
  .replaceAll(' class="active" link="true" aria-current="page"', '');
const suffix = home.slice(home.lastIndexOf('</main>'));
if (!/data-component="site-footer"/.test(suffix) || !/data-component="sidebar"/.test(prefix)) throw new Error('shell: menu or footer not found in index.html');

// ---- a page's own parts ----
function parts(src, name) {
  if (src.includes('<!-- ee-page -->')) {   // already in the shell: read back what we wrote
    const between = (a, b) => { const [i, j] = cut(src, a, b); return src.slice(i + a.length, j).trim(); };
    return { head: between('<!-- ee-head -->', '<!-- /ee-head -->').replace(/<link rel="stylesheet" href="\/assets\/page\.css(?:\?v=[^"]*)?">/, `<link rel="stylesheet" href="/assets/page.css?v=${PAGE_CSS_V}">`), cls: src.match(/<div data-ee-page="" class="([^"]*)">/)[1],
      content: between('<!-- ee-page -->', '<!-- /ee-page -->'), scripts: between('<!-- ee-scripts -->', '<!-- /ee-scripts -->') };
  }
  const head = src.slice(src.indexOf('<head>') + 6, src.indexOf('</head>'));
  const tags = (re) => head.match(re) || [];
  // the old site-wide card (og-card.png) gives way to the new preview; a page's own picture (/live's og-live.png) stays
  const og = (m) => (!/og-card\.png/.test(head) ? m : m
    .replace(/(<meta (?:property|name)="(?:og:image|og:image:secure_url|twitter:image)" content=")[^"]*(">)/, `$1${OG}$2`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*(">)/, `$1${OG_ALT}$2`));
  const icons = tags(/<link rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>/g);
  const ownIcons = icons.some((l) => !/href="\/(?:favicon|icons\/)/.test(l)) ? icons : [];
  let metas = tags(/<meta (?:name|property)="(?:description|robots|og:[^"]+|twitter:[^"]+)"[^>]*>/g).map(og);
  if (!metas.some((m) => m.includes('property="og:image"'))) metas.push(`<meta property="og:image" content="${OG}">`, '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">', `<meta property="og:image:alt" content="${OG_ALT}">`);
  if (!metas.some((m) => m.includes('name="twitter:card"'))) metas.push('<meta name="twitter:card" content="summary_large_image">');
  const sheets = tags(/<link rel="stylesheet"[^>]*>/g).filter((l) => !/brand\.utopiamodels\.ai\/v1\/(eagle-)?tokens\.css|\/fonts\/fonts\.css|\/assets\/page\.css/.test(l));
  const pageHead = [...tags(/<title>[\s\S]*?<\/title>/g), ...metas, ...tags(/<link rel="canonical"[^>]*>/g), ...ownIcons, ...sheets,
    `<link rel="stylesheet" href="/assets/page.css?v=${PAGE_CSS_V}">`, ...tags(/<style\b[\s\S]*?<\/style>/g), ...tags(/<script\b[\s\S]*?<\/script>/g)].join('\n');
  let body = src.slice(src.indexOf('<body'), src.lastIndexOf('</body>'));
  const bodyCls = (body.match(/^<body[^>]*class="([^"]*)"/) || [])[1] || '';
  const m = body.match(/<main\b([^>]*)>([\s\S]*)<\/main>/);
  const mainCls = (m[1].match(/class="([^"]*)"/) || [])[1] || '';
  let content = m[2].replace(/<footer class="eui-footer">[\s\S]*?<\/footer>/, '').trim();
  const rail = body.match(/<header class="rail"[\s\S]*?<nav aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/nav>/);
  if (rail && KEEP_MENU.includes(name)) {
    const links = [...rail[2].matchAll(/<a href="([^"]+)"><span>\[\d+\]<\/span><span>([^<]+)<\/span><\/a>/g)]
      .filter(([, href]) => href !== '/' && !href.startsWith('http'))
      .map(([, href, label], i) => `  <li><a href="${href}"><span data-slot="index" aria-hidden="true">[${i + 1}]</span><span data-slot="label">${label}</span></a></li>`);
    const list = `<nav data-ee="page-menu" aria-label="${rail[1] === 'Primary' ? 'Pages' : 'On this page'}"><ul>\n${links.join('\n')}\n</ul></nav>`;
    const end = content.indexOf('</section>');
    content = end < 0 ? `${list}\n${content}` : `${content.slice(0, end + 10)}\n${list}${content.slice(end + 10)}`;
  }
  body = body.replace(m[0], '<!--MAIN-->').replace(/^<body[^>]*>/, '');
  const scripts = (body.match(/<script\b[\s\S]*?<\/script>/g) || []);
  const rest = body.replace(/<header class="(?:rail|eui-nav)"[\s\S]*?<\/header>/, '').replace(/<footer\b[\s\S]*?<\/footer>/, '')
    .replace(/<a class="gh"[\s\S]*?<\/a>/, '').replace(/<a class="(?:eui-)?skip"[^>]*>[\s\S]*?<\/a>/, '').replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<!--(?!MAIN)[\s\S]*?-->/g, '');
  const before = rest.slice(0, rest.indexOf('<!--MAIN-->')).trim();
  const after = rest.slice(rest.indexOf('<!--MAIN-->') + 11).trim();
  return { head: pageHead, cls: [bodyCls, mainCls].filter(Boolean).join(' '), content: [before, content, after].filter(Boolean).join('\n'), scripts: scripts.join('\n') };
}

const build = (p) => `<!DOCTYPE html>
<!-- GENERATED by site/build/shell.mjs: OpenCode's shell, cut from site/index.html, around this page's content. Edit only between the ee-head, ee-page and ee-scripts markers. -->
<html lang="en" dir="ltr" data-locale="en"><head><meta charset="utf-8">
${shellHead}
${/<link rel="icon"/.test(p.head) ? '' : `${shellIcons}\n`}<!-- ee-head -->
${p.head}
<!-- /ee-head -->
</head>${prefix}<div data-slot="page"><div data-ee-page="" class="${p.cls}">
<!-- ee-page -->
${p.content}
<!-- /ee-page -->
</div></div>${suffix.replace('</body>', () => `<!-- ee-scripts -->\n${p.scripts}\n<!-- /ee-scripts -->\n</body>`)}
`;

let changed = 0;
for (const name of PAGES) {
  const f = `${name}.html`;
  const src = read(f);
  const out = build(parts(src, name));
  if (out !== src) { fs.writeFileSync(path.join(site, f), out); changed++; }
}
console.log(`shell: ${PAGES.length} pages, ${changed} changed`);
