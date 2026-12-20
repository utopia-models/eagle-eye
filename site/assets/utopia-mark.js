// The top-bar brand: the animated gold Utopia mark (Akhet, sun turning) followed by "Eagle Eye"; it replaces the Eagle icon.
// Tyler 12-20 ~21:20 Cairo (card): one logo, the animated Utopia mark, then the text "Eagle Eye".
// akhet-live.js and akhet-icon.svg are the Services files (utopia-models/sites services-site/public/), copied unchanged.
// The mark sits on a small dark rounded chip (brand token --uto-color-eagle-dark-mark-tile) so the gold reads on light pages.
// First paint (and no script): akhet-icon.svg, the same mark as a still tile.
import { akhetLive } from '/assets/akhet-live.js';
const small = matchMedia('(max-width:480px)').matches;
for (const slot of document.querySelectorAll('.utopia-mark')) {
  slot.style.cssText = `display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;line-height:0;box-sizing:border-box;height:${small ? 24 : 25}px;padding:0 7px;border-radius:6px;background:var(--uto-color-eagle-dark-mark-tile)`;
  const m = akhetLive(); m.style.height = small ? '14px' : '15px';
  slot.replaceChildren(m);
}
