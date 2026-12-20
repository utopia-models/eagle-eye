// The animated Utopia mark for the top bar: the Akhet made of gold sand grains, its sun disk turning like molten gold
// (inner grains faster, 0.18 + 0.5*(1 - r/R) rad/s). Copied from utopia-models/docs components/akhet-live.tsx (the header
// logo docs.utopiamodels.ai ran), ported from React to plain DOM. Tyler 12-20 ~20:25 Cairo: "I want that same animated gold
// Utopia logo for our top bar ... the animated one where the sun is actually rotating" (overrides gold-only-on-home for this logo).
// First paint is the static SVG; the sand takes over on the first frame. Reduced motion: one still frame. Off-screen: paused.
const VB = { x: 6, y: 168, w: 388, h: 138 }; // the mark's box in the 400x400 drawing space
const SUN = { x: 200, y: 236, r: 44 };
const GOLD = '212,169,78', LIT = '240,210,138', PALE = '225,228,255';
const NS = 'http://www.w3.org/2000/svg';

function drawAkhet(c) {
  const tri = (ax, ay, bx, by, cx, cy) => { c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(cx, cy); c.closePath(); };
  const pyr = () => { tri(22, 300, 111, 174, 200, 300); tri(200, 300, 289, 174, 378, 300); };
  c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineJoin = 'round'; c.lineCap = 'round';
  c.globalAlpha = 0.8; c.beginPath(); c.arc(SUN.x, SUN.y, SUN.r, 0, 6.2832); c.fill();
  c.globalAlpha = 1; c.lineWidth = 6; c.beginPath(); c.arc(SUN.x, SUN.y, SUN.r, 0, 6.2832); c.stroke();
  c.globalCompositeOperation = 'destination-out'; pyr(); c.fill(); c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 0.2; pyr(); c.fill();
  c.globalAlpha = 1; c.lineWidth = 7; tri(22, 300, 111, 174, 200, 300); c.stroke(); tri(200, 300, 289, 174, 378, 300); c.stroke();
  tri(111, 174, 125, 193, 97, 193); c.fill(); tri(289, 174, 303, 193, 275, 193); c.fill();
  c.lineWidth = 5; c.beginPath(); c.moveTo(6, 300); c.lineTo(394, 300); c.stroke();
}

const STILL = `<defs><mask id="akm"><rect x="0" y="0" width="400" height="400" fill="#fff"/><path d="M22 300 111 174 200 300ZM200 300 289 174 378 300Z" fill="#000"/></mask></defs>
<circle cx="200" cy="236" r="44" fill="rgb(${GOLD})" fill-opacity=".8" stroke="rgb(${LIT})" stroke-width="6" mask="url(#akm)"/>
<path d="M22 300 111 174 200 300ZM200 300 289 174 378 300Z" fill="rgb(${GOLD})" fill-opacity=".2" stroke="rgb(${GOLD})" stroke-width="7" stroke-linejoin="round"/>
<path d="M6 300H394" stroke="rgb(${GOLD})" stroke-width="5" stroke-linecap="round"/>`;

/** Returns a <span data-akhet> holding the still SVG and the sand canvas; size it with CSS (width or height, aspect is kept). */
export function akhetLive() {
  const wrap = document.createElement('span');
  wrap.dataset.akhet = '';
  wrap.style.cssText = `position:relative;display:inline-block;aspect-ratio:${VB.w} / ${VB.h};flex-shrink:0`;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `${VB.x} ${VB.y} ${VB.w} ${VB.h}`); svg.setAttribute('aria-hidden', 'true');
  svg.dataset.akhetStill = '';
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;transition:opacity .5s';
  svg.innerHTML = STILL;
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  wrap.append(svg, cv);
  requestAnimationFrame(() => start(cv, svg));
  return wrap;
}

function start(cv, still) {
  const x = cv.getContext('2d'); if (!x) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const D = Math.min(devicePixelRatio || 1, 2) * 2, r = cv.getBoundingClientRect();
  const W = r.width, H = r.height; if (!W || !H) return;
  cv.width = Math.round(W * D); cv.height = Math.round(H * D);
  const k = W / VB.w; // px per drawing unit
  // sample the mark into grains, weighted by alpha
  const sc = document.createElement('canvas'); sc.width = sc.height = 400;
  const sx = sc.getContext('2d', { willReadFrequently: true }); drawAkhet(sx);
  const d = sx.getImageData(0, 0, 400, 400).data, cand = [];
  for (let y = VB.y; y < VB.y + VB.h; y++) for (let xx = VB.x; xx < VB.x + VB.w; xx++) { const a = d[(y * 400 + xx) * 4 + 3]; if (a > 12) cand.push(xx, y, a / 255); }
  const N = 1500, gs = [];
  for (let guard = 0; gs.length < N && guard < N * 60; guard++) {
    const j = ((Math.random() * cand.length) / 3) | 0; if (Math.random() > cand[j * 3 + 2]) continue;
    const px = cand[j * 3] + Math.random() - 0.5, py = cand[j * 3 + 1] + Math.random() - 0.5, dx = px - SUN.x, dy = py - SUN.y, rr = Math.hypot(dx, dy);
    gs.push({ x: px, y: py, r: rr, a: Math.atan2(dy, dx), s: 0.7 + Math.random() * 1.1, sun: rr < SUN.r * 0.98, seed: Math.random() });
  }
  let raf = 0, visible = true; const t0 = performance.now();
  const frame = (now) => {
    const t = (now - t0) / 1000;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.globalCompositeOperation = 'lighter';
    for (const g of gs) {
      let u = g.x, v = g.y, lum;
      if (g.sun) { const a = g.a + t * (0.18 + 0.5 * (1 - g.r / SUN.r)) * 2; u = SUN.x + g.r * Math.cos(a); v = SUN.y + g.r * Math.sin(a);
        lum = 0.85 + 0.45 * Math.max(0, (g.r / SUN.r - 0.6) / 0.4) + 0.2 * Math.sin(t * 2.2 + g.seed * 6.28); }
      else lum = 0.6 + 0.3 * Math.sin(t * 1.3 + g.seed * 6.28 + u * 0.08);
      const px = (u - VB.x) * k * D, py = (v - VB.y) * k * D, sz = g.s * D * 0.55;
      x.fillStyle = g.seed > 0.8 ? `rgba(${PALE},${Math.min(1, lum * 0.55)})` : `rgba(${g.seed > 0.5 ? LIT : GOLD},${Math.min(1, lum * 0.75)})`;
      x.fillRect(px - sz / 2, py - sz / 2, sz, sz);
    }
    raf = !reduce && visible ? requestAnimationFrame(frame) : 0;
  };
  // pause when the top bar leaves the screen
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => {
    visible = e.isIntersecting; if (visible && !raf && !reduce) raf = requestAnimationFrame(frame);
  }).observe(cv);
  raf = requestAnimationFrame((n) => { frame(n); cv.dataset.on = '1'; still.style.opacity = '0'; });
}
