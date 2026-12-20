// The animated gold Utopia mark (Akhet, sun turning) in the eagleeye.sh top bar, beside the Eagle Eye logo; links to utopiamodels.ai.
// Tyler 12-20 ~20:28 Cairo: the same animated gold Utopia logo as docs and Services. akhet-live.js is the file Services ships
// (utopia-models/sites services-site/public/akhet-live.js), copied unchanged so both marks match.
import { akhetLive } from '/assets/akhet-live.js';
const logo = document.querySelector('.eui-nav__brand, header .logo');
if (logo) {
  const a = document.createElement('a');
  a.href = 'https://utopiamodels.ai'; a.className = 'utopia-mark'; a.setAttribute('aria-label', 'Utopia Models');
  a.style.cssText = 'display:inline-flex;align-items:center;margin-left:12px;line-height:0';
  const m = akhetLive(); m.style.height = matchMedia('(max-width:480px)').matches ? '18px' : '22px';
  a.append(m); logo.after(a);
}
