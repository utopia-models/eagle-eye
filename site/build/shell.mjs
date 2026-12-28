// Shell (fleet#19270 R13, R15): every other page on eagleeye.sh takes the homepage's menu, footer, fonts and colours.
// The shell is not redrawn: it is cut from the built site/index.html (OpenCode's page, Task 2) and wrapped around each page's own content.
// Run after the homepage build:  node site/build/home.mjs && node site/build/shell.mjs
// Idempotent: a page already in the shell keeps the content between its ee-page markers and only gets the shell refreshed.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['docs', 'open', 'pricing', 'self-host', 'start', 'live', 'privacy', 'terms', 'acceptable-use', 'leads', 'accounts', 'demo/index'];
const OG = 'https://eagleeye.sh/assets/og.png';
const OG_ALT = 'Eagle Eye, the #1 networking machine';
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
const cut = (s, a, b, from = 0) => { const i = s.indexOf(a, from); const j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`shell: ${a} .. ${b} not found`); return [i, j]; };

// ---- the shell, from the built homepage ----
const home = read('index.html');
const homeHead = home.slice(home.indexOf('<head>') + 6, home.indexOf('</head>'));
const keep = (re) => { const m = homeHead.match(re); if (!m) throw new Error(`shell: ${re} not in index.html head`); return m[0]; };
const shellHead = [
  keep(/<link href="\/vendor\/opencode\/_build\/assets\/shell-[^"]+\.css" rel="stylesheet">/),
  keep(/<script type="module" src="\/vendor\/opencode\/_build\/assets\/entry-[^"]+\.js"><\/script>/),
  ...homeHead.match(/<meta name="(viewport|apple-mobile-web-app-status-bar-style|theme-color|color-scheme|apple-mobile-web-app-title)"[^>]*>/g),
  ...homeHead.match(/<link rel="(icon|shortcut icon|apple-touch-icon|manifest)"[^>]*>/g),
  ...homeHead.match(/<link rel="preload"[^>]*as="font"[^>]*>/g),
  keep(/<style id="ee-home">[\s\S]*?<\/style>/),
].join('\n');
const bodyOpen = home.indexOf('<body>');
const mainOpen = home.match(/<main data-component="content"[^>]*>/);
const prefix = home.slice(bodyOpen, home.indexOf(mainOpen[0]) + mainOpen[0].length)
  .replace('data-page="home"', 'data-page="ee-page"')
  .replaceAll(' class="active" link="true" aria-current="page"', '');
const suffix = home.slice(home.lastIndexOf('</main>'));
if (!/data-component="site-footer"/.test(suffix) || !/data-component="sidebar"/.test(prefix)) throw new Error('shell: menu or footer not found in index.html');

// ---- a page's own parts ----
function parts(src) {
  if (src.includes('<!-- ee-page -->')) {   // already in the shell: read back what we wrote
    const between = (a, b) => { const [i, j] = cut(src, a, b); return src.slice(i + a.length, j).trim(); };
    return { head: between('<!-- ee-head -->', '<!-- /ee-head -->'), cls: src.match(/<div data-ee-page="" class="([^"]*)">/)[1],
      content: between('<!-- ee-page -->', '<!-- /ee-page -->'), scripts: between('<!-- ee-scripts -->', '<!-- /ee-scripts -->') };
  }
  const head = src.slice(src.indexOf('<head>') + 6, src.indexOf('</head>'));
  const tags = (re) => head.match(re) || [];
  const og = (m) => m
    .replace(/(<meta (?:property|name)="(?:og:image|og:image:secure_url|twitter:image)" content=")[^"]*(">)/, `$1${OG}$2`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*(">)/, `$1${OG_ALT}$2`);
  let metas = tags(/<meta (?:name|property)="(?:description|robots|og:[^"]+|twitter:[^"]+)"[^>]*>/g).map(og);
  if (!metas.some((m) => m.includes('property="og:image"'))) metas.push(`<meta property="og:image" content="${OG}">`, '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">', `<meta property="og:image:alt" content="${OG_ALT}">`);
  if (!metas.some((m) => m.includes('name="twitter:card"'))) metas.push('<meta name="twitter:card" content="summary_large_image">');
  const sheets = tags(/<link rel="stylesheet"[^>]*>/g).filter((l) => !/brand\.utopiamodels\.ai\/v1\/(eagle-)?tokens\.css|\/fonts\/fonts\.css/.test(l));
  const pageHead = [...tags(/<title>[\s\S]*?<\/title>/g), ...metas, ...tags(/<link rel="canonical"[^>]*>/g), ...sheets,
    '<link rel="stylesheet" href="/assets/page.css">', ...tags(/<style\b[\s\S]*?<\/style>/g), ...tags(/<script\b[\s\S]*?<\/script>/g)].join('\n');
  let body = src.slice(src.indexOf('<body'), src.lastIndexOf('</body>'));
  const bodyCls = (body.match(/^<body[^>]*class="([^"]*)"/) || [])[1] || '';
  const m = body.match(/<main\b([^>]*)>([\s\S]*)<\/main>/);
  const mainCls = (m[1].match(/class="([^"]*)"/) || [])[1] || '';
  const content = m[2].replace(/<footer class="eui-footer">[\s\S]*?<\/footer>/, '').trim();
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
<!-- ee-head -->
${p.head}
<!-- /ee-head -->
</head>${prefix}<div data-slot="page"><div data-ee-page="" class="${p.cls}">
<!-- ee-page -->
${p.content}
<!-- /ee-page -->
</div></div>${suffix.replace('</body>', `<!-- ee-scripts -->\n${p.scripts}\n<!-- /ee-scripts -->\n</body>`)}
`;

let changed = 0;
for (const name of PAGES) {
  const f = `${name}.html`;
  const src = read(f);
  const out = build(parts(src));
  if (out !== src) { fs.writeFileSync(path.join(site, f), out); changed++; }
}
console.log(`shell: ${PAGES.length} pages, ${changed} changed`);
