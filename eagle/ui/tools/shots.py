#!/usr/bin/env python3
"""Before/after screenshots for an Eagle Eye PR (change control, the owner 11-30: every PR carries 412 px and 1400 px shots).
  ~/.local/share/fleet-playwright/bin/python tools/shots.py <base_url> <out_prefix> [tabs]
Writes <out_prefix>-<tab>-<width>.png for the Hunts list, the first hunt's full page and (when asked) the other tabs, and prints
requests / KB / ms to the first rows at each width as one JSON line per width."""
import sys, json, time, os
from playwright.sync_api import sync_playwright

base, prefix = sys.argv[1], sys.argv[2]
tabs = (sys.argv[3] if len(sys.argv) > 3 else "hunts,page").split(",")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome") if __import__("os").path.exists("/usr/bin/google-chrome") else p.chromium.launch()
    for w, h in ((412, 900), (1400, 900)):
        ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, timezone_id="America/New_York")
        pg = ctx.new_page(); reqs = []
        pg.on("response", lambda r: reqs.append((r.url, int((r.headers.get("content-length") or 0)))))
        t0 = time.time()
        pg.goto(base, wait_until="domcontentloaded")
        try: pg.wait_for_selector("[data-row]", timeout=30000)
        except Exception: pass
        first = int((time.time() - t0) * 1000)
        pg.wait_for_timeout(2500)
        kb = round(sum(s for _, s in reqs) / 1024)
        print(json.dumps({"width": w, "requests": len(reqs), "kb_declared": kb, "first_rows_ms": first}))
        if "hunts" in tabs: pg.screenshot(path=f"{prefix}-hunts-{w}.png")
        if "page" in tabs:
            row = pg.locator("[data-row]").filter(has=pg.locator(os.environ["PAGE_ROW"])) if os.environ.get("PAGE_ROW") else pg.locator("[data-row]")   # PAGE_ROW: a selector the row must contain, e.g. [data-state-chip="sent"]
            row.first.locator(".tgt").click(); pg.wait_for_timeout(1500); pg.screenshot(path=f"{prefix}-page-{w}.png", full_page=False)
            pg.keyboard.press("Escape"); pg.wait_for_timeout(600)
        for t in [x for x in tabs if x not in ("hunts", "page")]:
            pg.click(f'[data-tab="{t}"]'); pg.wait_for_timeout(2000); pg.screenshot(path=f"{prefix}-{t}-{w}.png")
        ctx.close()
    b.close()
