// Cuts from OpenCode's vendored entry bundle (fleet#19270 R6): the parts that show OpenCode's own
// name or content when a visitor acts. Run by site/build/vendor.sh after vendoring; safe to run again.
// Each cut must match exactly once (or already be applied), so a changed bundle fails loudly.
//   node site/build/vendor-cuts.mjs <entry-*.js>
import fs from 'node:fs';

const CUTS = [
  // Ctrl+K, Cmd+K and "/" open OpenCode's whole-site search palette.
  ['search shortcut', "A(`keydown`,e=>{if(!i){if(e.key===`Meta`||e.key===`Control`)return void a();u(e)&&(e.preventDefault(),n.via=e.key===`/`?`slash`:`shortcut`,a())}});", ''],
  // Right-click or long-press on the corner logo opens OpenCode's brand menu (its logos, /brand, /press).
  ['logo brand menu', 'function a(a){if(!a.target.closest?.(`[data-nav-logo]`))return;', 'function a(a){return;if(!a.target.closest?.(`[data-nav-logo]`))return;'],
  // window.opencode in DevTools ("Type opencode to install ... OpenCode") and its lite terminal.
  ['console hint', 'function l(){if(Object.hasOwn(window,`opencode`))return;', 'function l(){return;if(Object.hasOwn(window,`opencode`))return;'],
  // The "m d" shortcut and boot flag that switch the page to OpenCode's Markdown view.
  ['markdown view', 'M.hasAttribute(`data-markdown-boot`)&&c().then(e=>e.toggle(!0)),A(`keydown`,ee({prefetch:d,toggle:()=>void c().then(e=>e.toggle()),shown:()=>M.hasAttribute(`data-markdown`)})),', ''],
  // The "Hex, voice dictation" orb, a promotion for an OpenCode product.
  ['orb', 't(()=>l()),addEventListener(`load`,()=>t(()=>void o(()=>import(`./orb-BGF2Qa8j.js`).then(e=>e.default()),[])),{once:!0});', 't(()=>l());/*ee-cut: orb*/'],
];

// A removal leaves a marker, so a second run knows it was applied rather than lost.
for (const c of CUTS) if (!c[2]) c[2] = `/*ee-cut: ${c[0]}*/`;

const file = process.argv[2];
let js = fs.readFileSync(file, 'utf8');
for (const [name, find, put] of CUTS) {
  const n = js.split(find).length - 1;
  if (n === 1) { js = js.replace(find, () => put); continue; }
  if (n === 0 && put && js.includes(put)) continue;
  throw new Error(`vendor-cuts: "${name}" matched ${n} times in ${file}`);
}
fs.writeFileSync(file, js);
console.log(`vendor-cuts: ${CUTS.length} cuts in ${file}`);
