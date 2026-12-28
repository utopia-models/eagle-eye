// The footer's draggable letters (R4, R7): OpenCode's wordmark face, spelling "eagleeye" with our glyphs.
// OpenCode's drag code (vendor/opencode/_build/assets/wordmark-*.js) draws eight letters from the shape list
// in its data module; faceData() is that list for our letters, and faceMarkup() is the server render of the
// face (services/site/src/component/site/marks.tsx at the pin) with those shapes. The corner timings are
// OpenCode's own computation from the same module, ported.
// OpenCode's letters sit in equal 30-unit cells. Ours follow the approved picture (refs/c7-ours-1440.png,
// laid out by refs/full.js): 30 units per letter, 12 for the narrow l, and a 12-unit word gap after "eagle".
// patchModule() teaches the drag code those cells, and keeps the face on one line on phones (refs/c7-ours-390.png).
import { G } from './art.mjs';

export const WORD = 'eagleeye';
/** A letter's advance: 30 units, 12 for the l (6 wide, 6 spacing). */
export const ADVANCE = (ch) => (ch === 'l' ? 12 : 30);
/** The word gap: 12 units after the fifth slot, between "eagle" and "eye". */
export const GAP_AFTER = 4, GAP = 12;
/** Each slot's x for letters in this order (indexes into WORD). */
export function slotX(order) {
  let x = 0;
  return order.map((li, s) => { const at = x; x += ADVANCE(WORD[li]) + (s === GAP_AFTER ? GAP : 0); return at; });
}
export const HOME = slotX([...WORD].map((_, i) => i));

const move = (d, dx) => d.replace(/([MH])(-?\d+(?:\.\d+)?)/g, (_, c, x) => `${c}${+x + dx}`);

/** [{kind, d}] in OpenCode's order: per letter, its inner shape then its solid shape. */
export function faceData() {
  return [...WORD].flatMap((ch, i) => {
    const solid = G[ch].find(([, inner]) => !inner)[0];
    const inner = (G[ch].find(([, isInner]) => isInner) || [solid])[0];
    const dx = HOME[i];
    return [{ kind: 'inner', d: move(inner, dx) }, { kind: 'open', d: move(solid, dx) }];
  });
}

// --- OpenCode's corner timing (wordmark data module), ported.
function subpaths(d) {
  const tok = d.match(/[MHVZ]|-?\d+(?:\.\d+)?/g) ?? [];
  const out = []; let x = 0, y = 0;
  for (let i = 0; i < tok.length; i++) {
    const c = tok[i];
    if (c === 'M') { x = +tok[++i]; y = +tok[++i]; out.push([]); }
    if (c === 'H') x = +tok[++i];
    if (c === 'V') y = +tok[++i];
    if (c !== 'Z') out[out.length - 1].push([x, y]);
  }
  return out;
}
const B = [0.65, 0, 0.35, 1];
function ease(v) {
  const bez = (t, p1, p2) => 3 * p1 * t * (1 - t) ** 2 + 3 * p2 * t ** 2 * (1 - t) + t ** 3;
  const solve = (lo, hi, n) => { const mid = (lo + hi) / 2; return n === 0 ? mid : bez(mid, B[1], B[3]) < v ? solve(mid, hi, n - 1) : solve(lo, mid, n - 1); };
  return bez(solve(0, 1, 24), B[0], B[2]);
}
function corners(d) {
  return subpaths(d).flatMap((pts) => {
    const n = pts.length > 1 && pts[0].join() === pts.at(-1).join() ? pts.slice(0, -1) : pts;
    const area = n.reduce((s, [x, y], i) => { const b = n[(i + 1) % n.length]; return s + x * b[1] - b[0] * y; }, 0);
    const r = area < 0 ? [...n].reverse() : n;
    const start = r.reduce((best, p, i) => { const q = r[best]; return p[0] + p[1] < q[0] + q[1] || (p[0] + p[1] === q[0] + q[1] && p[1] < q[1]) ? i : best; }, 0);
    const a = [...r.slice(start), ...r.slice(0, start)];
    const len = a.map((p, i) => { const b = a[(i + 1) % a.length]; return Math.abs(b[0] - p[0]) + Math.abs(b[1] - p[1]); });
    const total = len.reduce((s, v) => s + v, 0);
    return a.map((p, i) => ({ point: p, share: len.slice(0, i).reduce((s, v) => s + v, 0) / total }));
  });
}

/** The face's <svg>, as OpenCode renders it, with our letters. */
export function faceMarkup() {
  const data = faceData();
  const letters = [...WORD].map((ch, i) => {
    const [inner, solid] = [data[i * 2].d, data[i * 2 + 1].d];
    const at = new Map();
    for (const c of [...corners(inner), ...corners(solid)]) {
      const k = c.point.join(), v = ease(c.share);
      if ((at.get(k)?.at ?? 1) > v) at.set(k, { point: c.point, at: v });
    }
    const nodes = [...at.values()].map(({ point: [x, y], at: v }) => `<rect data-slot="node" style="--at:${v.toFixed(3)}" x="${+(x - 0.45).toFixed(2)}" y="${+(y - 0.45).toFixed(2)}" width="0.9" height="0.9" />`).join('');
    return `<g data-slot="letter" data-letter="${i}" style="--slot:${i};--home:${i};--i:${i};--ee-dx:0" role="option" aria-roledescription="draggable letter" aria-label="${ch}, position ${i + 1} of ${WORD.length}" aria-selected="false" aria-posinset="${i + 1}" aria-setsize="${WORD.length}" tabindex="${i ? -1 : 0}"><path d="${solid}" data-slot="fill" /><path d="${inner}" data-slot="outline" /><path d="${solid}" data-slot="outline" />${nodes}<rect data-slot="focus" x="${HOME[i] - 3}" y="-3" width="${ADVANCE(ch)}" height="54" /></g>`;
  }).join('');
  return `<svg viewBox="0 0 234 48" preserveAspectRatio="xMinYMin meet" data-slot="face" style="--wm-letter:700ms;--wm-stagger:150ms;--wm-hairline:1px;--wm-pattern:url(#mark-hatch-001);--wm-pattern-active:url(#mark-hatch-001-active)" data-play="" role="listbox" aria-label="eagle eye" aria-describedby="000" aria-orientation="horizontal"><defs><pattern id="mark-hatch-001" width="1" height="1" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1" /></pattern><pattern id="mark-hatch-001-active" width="1" height="1" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1" data-slot="active" /></pattern></defs><g data-slot="stage">${letters}</g></svg>`;
}

// Exact edits to OpenCode's drag code, each [name, from, to]. Each must match once or already be applied.
const EE = 'var EEW=o.map(e=>e.char===`l`?12:30),EEX=v=>{let x=0;return v.map((e,s)=>{let p=x;x+=EEW[e]+(s===4?12:0);return p})},EEH=EEX(o.map((e,t)=>t));';
const EDITS = [
  // The cells: our widths and word gap (slotX above, inlined).
  ['cells', 'function g(t,n){let r=t.querySelector(', `/*ee:cells*/${EE}function g(t,n){let r=t.querySelector(`],
  // Each letter's offset from its home x, for the stylesheet (--ee-dx, in units).
  ['offset', 'e.style.setProperty(`--i`,String(r)),', 'e.style.setProperty(`--i`,String(r)),e.style.setProperty(`--ee-dx`,String(EEX(v)[r]-EEH[t])),'],
  // The dragged letter follows the pointer from its own cell.
  ['drag', 'let e=O(M.slot),', 'let e={x:EEX(M.before)[M.slot],y:0},'],
  ['home', '${t-M.letter*30}px', '${t-EEH[M.letter]}px'],
  // Its new slot: how many other letters' centres lie left of its centre.
  ['drop', 'let r=E()?o.length/c:1,a=o.length/r,s=w(M.letter),u=(e,t,n,r)=>{let i=Math.floor((e-n/2-m)/n)+1,a=Math.ceil((e+n/2+m)/n)-1;return Math.max(0,Math.min(r-1,i>t?i:a<t?a:t))},d=u(n,Math.floor(s/a),l,r),f=u(t,s%a,30,a),p=d*a+f;',
    'let s=w(M.letter),X=EEX(v),cc=t+EEW[M.letter]/2,p=v.filter(e=>e!==M.letter&&X[w(e)]+EEW[e]/2<cc).length;'],
  // One line on phones too: OpenCode's 4-per-row phone grid is off.
  ['one-line', 'u=`(max-width: 40rem)`', 'u=`(max-width: 0px)`/*ee:one-line*/'],
];

/** OpenCode's wordmark data module with our shapes, word and cells in place of its own. */
export function patchModule(js) {
  const list = `var t=${JSON.stringify(faceData()).replace(/"(kind|d)":/g, '$1:').replace(/"/g, '`')};function n(`;
  let out = js.replace(/var t=\[\{kind:[\s\S]*?\}\];function n\(/, list).replace(/\[\.\.\.`(?:opencode|eagleeye)`\]/, `[...\`${WORD}\`]`);
  if (!out.includes(`[...\`${WORD}\`]`) || !out.includes(list)) throw new Error('face: wordmark data module did not match');
  for (const [name, from, to] of EDITS) {
    if (out.includes(to)) continue;
    if (out.split(from).length !== 2) throw new Error(`face: wordmark edit "${name}" did not match once`);
    out = out.replace(from, () => to);
  }
  return out;
}
