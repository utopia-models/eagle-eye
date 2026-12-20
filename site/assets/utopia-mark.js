// The animated gold Utopia mark (Akhet, sun turning) in the eagleeye.sh top bar, beside the Eagle Eye logo; links to utopiamodels.ai.
// Tyler 12-20 ~20:28 Cairo: the same animated gold Utopia logo as docs and Services. akhet-live.js is the file Services ships
// (utopia-models/sites services-site/public/akhet-live.js), copied unchanged so both marks match.
import { akhetLive } from '/assets/akhet-live.js';
const logo = document.querySelector('.eui-nav__brand, header .logo');
if (logo) {
  const a = document.createElement('a');
  a.href = 'https://utopiamodels.ai'; a.className = 'utopia-mark'; a.setAttribute('aria-label', 'Utopia Models');
  // a small dark rounded chip, the same tile as the Eagle Eye icon beside it, so the gold reads on the light pages too
  const small = matchMedia('(max-width:480px)').matches;
  a.style.cssText = `display:inline-flex;align-items:center;justify-content:center;margin-left:10px;line-height:0;box-sizing:border-box;height:${small ? 24 : 25}px;padding:0 7px;border-radius:6px;background:var(--uto-color-eagle-dark-mark-tile)`;
  const m = akhetLive(); m.style.height = small ? '14px' : '15px';
  a.append(m); logo.after(a);
}
