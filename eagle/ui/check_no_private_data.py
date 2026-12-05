#!/usr/bin/env python3
"""CI: the Eagle Eye UI (eagle/ui/static, minus vendored libs) is tenant-agnostic and will be public (fleet#6125).
It may carry no person's data: no email, tailnet IP, secret, Drive/Docs link, home path, or a tenant's name / slug (taken from
eagle/server/tenants/*.json) in code. Comments are skipped; tenant specifics live in tenants/<slug>.json and the database.
Run: python3 eagle/ui/check_no_private_data.py   (exit 1 lists every hit)"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "static")
SKIP_DIRS = {"vendor", "fonts", "icons", "oneshot"}
TEXT = (".html", ".js", ".css", ".mjs", ".json", ".svg")
names = set()
TENANTS = os.path.join(HERE, "..", "server", "tenants")   # the public eagle-eye copy holds only _template.json here
for f in os.listdir(TENANTS):
    if f.endswith(".json") and not f.startswith("_"):
        t = json.load(open(os.path.join(TENANTS, f)))
        names |= {f[:-5]} | {w.lower() for w in re.findall(r"[A-Za-z]{4,}", t.get("name", ""))}
RULES = [
    ("email address", re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")),
    ("tailnet / private IP", re.compile(r"\b(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+(\.\d+)?\b|\.ts\.net\b")),
    ("secret", re.compile(r"(ghp_|github_pat_|sk-[A-Za-z0-9]{16,}|xox[bp]-|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9._-]{20,})")),
    ("Drive / Docs link", re.compile(r"(docs|drive)\.google\.com/\S*[A-Za-z0-9_-]{25,}")),
    ("home path", re.compile(r"/(home|Users)/[a-z][\w-]+/")),
] + ([("tenant name", re.compile(r"\b(" + "|".join(sorted(map(re.escape, names))) + r")\b", re.I))] if names else [])
def code_only(text, ext):
    if ext in (".js", ".mjs", ".html"):
        text = re.sub(r"(?m)^[ \t]*//[^\n]*", "", text)       # whole-line comments first: they may contain "/*"
    text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    if ext == ".html":
        text = re.sub(r"<!--.*?-->", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    if ext in (".js", ".mjs", ".html"):
        text = re.sub(r"(^|[\s;{}),])//[^\n]*", r"\1", text)
    return text
bad = []
for root, dirs, files in os.walk(STATIC):
    dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
    for f in files:
        ext = os.path.splitext(f)[1]
        if ext not in TEXT: continue
        p = os.path.join(root, f)
        for n, line in enumerate(code_only(open(p, errors="replace").read(), ext).split("\n"), 1):
            for what, rx in RULES:
                m = rx.search(line)
                if m: bad.append(f"{os.path.relpath(p, HERE)}:{n}: {what}: {m.group(0)[:60]}")
print("\n".join(bad) if bad else "ok: no private data in the Eagle Eye UI")
sys.exit(1 if bad else 0)
