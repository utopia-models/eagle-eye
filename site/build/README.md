# eagleeye.sh build

One build command, from the repo root:

```sh
node site/build/home.mjs && node site/build/shell.mjs
```

- `home.mjs` writes `site/index.html` from OpenCode's vendored page (`site/vendor/opencode/`, pinned in `SOURCE`) with Eagle Eye's words (`strings.mjs`), facts (`facts.json`) and card art (`art.mjs`).
- `shell.mjs` then cuts the menu, footer, fonts and colour tokens out of the built `site/index.html` and wraps every other page (`docs`, `open`, `pricing`, `self-host`, `start`, `live`, `privacy`, `terms`, `acceptable-use`, `leads`, `accounts`, `demo/index`) in them. It is idempotent: a second run changes nothing.
- A page's own words live between its `<!-- ee-page -->` markers, its title, preview tags and content sheets between `<!-- ee-head -->`, and its scripts between `<!-- ee-scripts -->`. Edit there; everything outside the markers is rewritten by `shell.mjs`.
- `/assets/page.css` points each page's content sheet (`/styles.css`, Eagle UI) at OpenCode's colour and font tokens.
- `site/assets/og.png` is the link preview: a 1200x630 screenshot of the built homepage's top.

Tests: `node --test site/test/*.mjs` and `node --test site-worker/routes.test.cjs` (plus `node --experimental-sqlite site-worker/waitlist-*.test.cjs`).
