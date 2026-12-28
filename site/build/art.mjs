// The homepage card pictures and the "eagle eye" lettering, drawn in our own code.
// Motion lives in ../assets/home-art.css; every picture at rest is the approved still.

// "eagle eye" on a 6-unit pixel grid: [path, is it the darker inner fill].
export const G = {
  e: [['M24 24V30H6V24H24Z', 1], ['M24 24H6V30H24V36H0V6H24V24ZM6 18H18V12H6V18Z', 0]],
  a: [['M6 24H18V30H6Z', 1], ['M0 6H24V36H0V18H18V12H0ZM6 24V30H18V24Z', 0]],
  g: [['M6 18H18V30H6Z', 1], ['M0 6H24V48H0V42H18V36H0ZM6 12V30H18V12Z', 0]],
  l: [['M0 0H6V36H0Z', 0]],
  y: [['M6 18H18V30H6Z', 1], ['M0 6H6V30H18V6H24V48H0V42H18V36H0Z', 0]],
};

// Each letter of "eagle eye" with its x offset, and the word's width.
function letters() {
  const list = [];
  let x = 0;
  for (const ch of 'eagle eye') {
    if (ch === ' ') { x += 12; continue; }
    list.push([ch, x]);
    x += ch === 'l' ? 12 : 30;
  }
  return { list, width: x - 6 };
}

const titleGroups = () => letters().list.map(([ch, x]) =>
  `<g transform="translate(${x} 0)">${G[ch].map(([d, inner]) => `<path fill-rule="evenodd" fill="${inner ? '#2b2b2b' : '#5a5a5a'}" d="${d}"/>`).join('')}</g>`).join('');

/** The first card's "eagle eye" lettering. */
export function cardTitle() {
  return `<svg data-ours="" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${letters().width} 48" role="img" aria-label="eagle eye">${titleGroups()}</svg>`;
}

/** The footer wordmark: outlined, hatched letters with corner handles. */
export function wordmark() {
  let shapes = '', handles = '';
  for (const [ch, x] of letters().list) {
    const d = G[ch].find(([, inner]) => !inner)[0];
    shapes += `<path transform="translate(${x} 0)" fill-rule="evenodd" fill="url(#ee-hatch)" stroke="#dcdcdc" stroke-width=".2" d="${d}"/>`;
    let cx = 0, cy = 0;
    const seen = new Set();
    for (const [, c, a, b] of d.matchAll(/([MHVZ])(-?\d+)?(?: (-?\d+))?/g)) {
      if (c === 'M') { cx = +a; cy = +b; }
      if (c === 'H') cx = +a;
      if (c === 'V') cy = +a;
      if (c === 'Z' || seen.has(`${cx},${cy}`)) continue;
      seen.add(`${cx},${cy}`);
      handles += `<rect x="${+(x + cx - 0.45).toFixed(2)}" y="${+(cy - 0.45).toFixed(2)}" width=".9" height=".9" fill="#fbfbfb" stroke="#cfcfcf" stroke-width=".2"/>`;
    }
  }
  return `<svg data-ours="" xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${letters().width + 2} 50" width="100%" style="display:block;overflow:visible" role="img" aria-label="eagle eye"><defs><pattern id="ee-hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.2" stroke="#e9e9e9" stroke-width=".25"/></pattern></defs>${shapes}${handles}</svg>`;
}

const sans = 'font-family="Inter,sans-serif"', mono = 'font-family="OpenMono,monospace"';
const svg = (card, body) => `<svg data-ours="" data-card-art="${card}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 303.5 379.4" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;background:#161616" aria-hidden="true">${body}</svg>`;

const desktop = () => svg('desktop', `<g transform="translate(40 127) scale(${+(223 / letters().width).toFixed(5)})">${titleGroups()}</g>
<rect x="21.3" y="183.4" width="262" height="50.6" rx="5" fill="#242424" stroke="#303030" stroke-width=".7"/>
<text class="ee-type" x="30.6" y="201.6" ${sans} font-size="7.6" fill="#8a8a8a">Who do you want to meet?</text>
<rect class="ee-caret" x="30.6" y="194.6" width=".8" height="8.6" fill="#eee" opacity="0"/>
<path d="M31 221.5h7M34.5 218v7" stroke="#8a8a8a" stroke-width=".7"/>
<text x="50.6" y="224.2" ${sans} font-size="7.6" fill="#b5b5b5">Claude Opus 5.5</text><path d="M114 220.5l2 2 2-2" stroke="#8a8a8a" stroke-width=".7" fill="none"/>
<rect x="262.4" y="213.5" width="16" height="16" rx="3" fill="#6e6e6e"/><path d="M270.4 225.5v-8m-3 3l3-3 3 3" stroke="#1c1c1c" stroke-width=".9" fill="none"/>
<g class="ee-wide"><rect x="29.6" y="243" width="9" height="9" rx="2" fill="#6e6e6e"/><text x="34.1" y="249.8" ${sans} font-size="6" text-anchor="middle" fill="#161616" font-weight="600">E</text>
<text x="42" y="250.2" ${sans} font-size="7.6" fill="#b5b5b5">your-network</text><text x="93" y="250.2" ${sans} font-size="7.6" fill="#5c5c5c">/</text>
<rect x="99.5" y="244" width="7" height="5" rx=".8" stroke="#8a8a8a" stroke-width=".7" fill="none"/><path d="M101 251h4" stroke="#8a8a8a" stroke-width=".7"/><text x="110" y="250.2" ${sans} font-size="7.6" fill="#b5b5b5">Local</text></g>`);

const terminal = () => svg('terminal', `<rect x="71" y="135" width="240" height="81" fill="#1f1f1f"/><rect x="66" y="135" width="1.2" height="81" fill="#5b9cf5"/>
<rect class="ee-cursor" x="89" y="153" width="9" height="18" fill="#eee"/>
<text class="ee-type" x="89" y="203.5" ${mono} font-size="15" xml:space="preserve"><tspan fill="#5b9cf5">curl</tspan><tspan fill="#eee"> eagleeye.sh/install</tspan></text>
<g fill="#33425c">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect class="ee-spin" style="--d:${i / 10}s" x="${72 + i * 9}" y="234" width="1.6" height="1.6"/>`).join('')}</g>
<text x="153" y="239.5" ${mono} font-size="15" xml:space="preserve"><tspan fill="#eee">esc</tspan><tspan fill="#777"> interrupt</tspan></text>`);

// The Mobile card's ball: a screen-aligned dot grid shaded as a lit sphere. Columns are grouped so
// the CSS can run a dimming wave across them, which reads as the ball turning.
function ball() {
  const cx = 151.7, cy = 189, R = 90, grid = 86, step = 5, turn = 6;
  const glow = (x, y, gx, gy, rx, ry) => Math.exp(-(((x - gx) / rx) ** 2 + ((y - gy) / ry) ** 2));
  const n = (v) => +v.toFixed(2);
  let columns = '';
  for (let x = -17 * step; x <= 17 * step; x += step) {
    let dots = '';
    for (let y = -17 * step; y <= 17 * step; y += step) {
      const r = Math.hypot(x, y) / grid;
      if (r >= 0.99) continue;
      const depth = Math.sqrt(1 - r * r);
      const light = 0.14 + 0.95 * glow(x, y, -12, -30, 58, 27) + 0.42 * glow(x, y, -4, 34, 34, 26) + (y < 0 ? 0.16 : 0);
      dots += `<circle cx="${n(cx + x)}" cy="${n(cy + y)}" r="${n(1.75 * (0.25 + 0.75 * depth ** 0.7))}" opacity="${n(Math.min(1, light * depth ** 0.6))}"/>`;
    }
    const phase = Math.asin(Math.max(-1, Math.min(1, x / grid))) / (2 * Math.PI);
    columns += `<g class="ee-wave" style="--d:${n((phase + 0.25) * turn)}s">${dots}</g>`;
  }
  return `<defs><radialGradient id="ee-ball-shell" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="#2c2c2c"/><stop offset=".45" stop-color="#0b0b0b"/><stop offset="1" stop-color="#030303"/></radialGradient>
<linearGradient id="ee-ball-rim" x1="0" y1="0" x2="1" y2=".6"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="ee-ball-shine"><stop offset="0" stop-color="#fff" stop-opacity=".4"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<radialGradient id="ee-ball-shadow"><stop offset=".72" stop-color="#000" stop-opacity=".9"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
<g data-ball=""><circle cx="${cx + 3}" cy="${cy + 7}" r="${R + 10}" fill="url(#ee-ball-shadow)"/>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#ee-ball-shell)"/>
<circle cx="${cx}" cy="${cy}" r="${R - 1.2}" fill="none" stroke="url(#ee-ball-rim)" stroke-width="2.4"/>
<g fill="#fff">${columns}</g>
<circle cx="${cx - 29}" cy="${cy - 48}" r="17" fill="url(#ee-ball-shine)"/></g>`;
}

const mobile = () => svg('mobile', ball());

const api = () => svg('api', `<g ${mono} font-size="14.5" xml:space="preserve"><text class="ee-type" x="36" y="159"><tspan fill="#a878e0">python3</tspan><tspan fill="#eee"> adapters/csv_feed.py</tspan></text>
<text class="ee-type" style="--d:1s" x="54" y="176.4" fill="#7fd88f">"ledger.csv"</text><text class="ee-type" style="--d:2s" x="36" y="211"><tspan fill="#f0a070">&gt;</tspan><tspan fill="#eee"> data.json</tspan></text></g>`);

/** The four card pictures, in card order: Desktop, Terminal, Mobile, API. */
export function art() {
  return [desktop(), terminal(), mobile(), api()];
}
