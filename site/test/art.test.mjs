import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { art, wordmark, cardTitle } from '../build/art.mjs';

// Minimal XML well-formedness: one <svg> root, tags nest, attributes quoted and not repeated.
function parse(svg) {
  const tag = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/y;
  const stack = [], tags = [];
  for (let i = 0; i < svg.length;) {
    if (svg[i] !== '<') {
      const end = svg.indexOf('<', i);
      assert.ok(end > 0 && !/&(?!(amp|lt|gt|quot);)/.test(svg.slice(i, end)), `bad text at ${i}`);
      i = end;
      continue;
    }
    tag.lastIndex = i;
    const m = tag.exec(svg);
    assert.ok(m, `bad tag at ${i}: ${svg.slice(i, i + 80)}`);
    const [, close, name, attrs, self] = m;
    if (close) assert.equal(stack.pop(), name);
    else {
      const names = [...attrs.matchAll(/([\w:-]+)="/g)].map((a) => a[1]);
      assert.equal(new Set(names).size, names.length, `repeated attribute on <${name}>`);
      tags.push({ name, names, attrs });
      if (!self) stack.push(name);
    }
    i = tag.lastIndex;
    assert.ok(stack.length || i === svg.length, 'content after root');
  }
  assert.equal(stack.length, 0);
  assert.equal(tags[0].name, 'svg');
  return tags;
}

test('art: four SVG cards, each ours', () => {
  const cards = art();
  assert.equal(cards.length, 4);
  for (const svg of cards) assert.ok(parse(svg)[0].names.includes('data-ours'));
  assert.match(cards[0], /Who do you want to meet\?/);
  assert.match(cards[1], /eagleeye\.sh\/install/);
  assert.match(cards[3], /adapters\/csv_feed\.py/);
});

test('mobile card draws our own ball, no video', () => {
  const mobile = art()[2];
  assert.ok(parse(mobile).some((t) => t.names.includes('data-ball')));
  assert.doesNotMatch(mobile, /<video|<image|href=/);
});

test('wordmark: eight letter paths', () => {
  assert.equal(parse(wordmark()).filter((t) => t.name === 'path').length, 8);
});

test('card title spells eagle eye and is used on the first card', () => {
  const title = cardTitle();
  const letters = parse(title).filter((t) => t.name === 'g');
  assert.equal(letters.length, 8);
  assert.ok(art()[0].includes(title.slice(title.indexOf('<g '), title.lastIndexOf('</svg>'))));
});

test('reduced motion stills the card art', () => {
  const css = readFileSync(new URL('../assets/home-art.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\[data-ours\] \*[^{}]*\{[^}]*animation: none/);
});

const styles = () => readFileSync(new URL('../assets/home-art.css', import.meta.url), 'utf8');

test('rest state: no animation applies its first frame during the delay', () => {
  assert.doesNotMatch(styles(), /animation[^;{}]*\b(backwards|both)\b/);
});

test('rest state: no delay offset is negative', () => {
  const offsets = art().join('').match(/--d:[^;"]+/g);
  assert.ok(offsets.length > 0);
  for (const d of offsets) assert.ok(parseFloat(d.slice(4)) >= 0, d);
});

test('motion starts from the still: typing and spinner begin at their resting look', () => {
  assert.match(styles(), /@keyframes ee-type \{\s*0%,[^{]*\{\s*clip-path: inset\(-20% 0 -20% 0\);/);
  assert.match(styles(), /@keyframes ee-spin \{\s*0%,\s*60%,\s*100% \{\s*fill: #33425c;/);
});

test('reduced motion also cancels the hover scale', () => {
  const reduced = styles().slice(styles().indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\[data-slot="media"\]:hover \[data-ours\][^{}]*\{[^}]*scale: none/);
});
