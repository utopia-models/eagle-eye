#!/usr/bin/env python3
"""The Eagle Eye server is public (fleet#6311): it may carry no person's data. Scans the server tree for an email address
(other than example.*), a tailnet / private IP, a secret, a Drive / Docs link, a home path, a phone number, and (with --deny-dir)
any name, slug or email found in private tenant or seed config. Comments and tests are scanned too: they ship.

  python3 check_no_private_data.py                         generic rules, on this directory
  python3 check_no_private_data.py --deny-dir PRIV [...]   also forbid every name/email/slug found in PRIV/*.json (files starting "_" skipped)
Exit 1 lists every hit. The fleet's sync (tools/sync_to_eagle_eye.py) runs it with the private tenants/ and seed/ dirs."""
import argparse, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKIP_DIRS = {"node_modules", ".git", "__pycache__"}
SKIP_FILES = {"package-lock.json", "check_no_private_data.py"}
TEXT = (".ts", ".js", ".mjs", ".json", ".sql", ".md", ".py", ".sh", ".yml", ".yaml", ".txt", ".html", ".css")
OK_EMAIL = re.compile(r"@(example\.(com|org|net)|acme\.(com|dev|io)|test\.test|localhost)$|^(noreply|no-reply)@", re.I)
RULES = [
    ("email address", re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]*[A-Za-z]")),
    ("tailnet / private IP", re.compile(r"\b(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+(\.\d+)?\b|\.ts\.net\b")),
    ("secret", re.compile(r"(ghp_|github_pat_|sk-[A-Za-z0-9]{16,}|xox[bp]-|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9._-]{20,})")),
    ("Drive / Docs link", re.compile(r"(docs|drive)\.google\.com/\S*[A-Za-z0-9_-]{25,}")),
    ("home path", re.compile(r"/(home|Users)/[a-z][\w-]+/")),
    ("phone number", re.compile(r"(?<![\w.])\+(?!1555555)\d{10,14}\b")),
]


def deny_words(dirs):
    """Names, slugs and emails in private config: the file's slug, every `name`, `title`, `slug` and email value (words of 4+ letters)."""
    words, emails = set(), set()
    def person(v):   # a workspace's own name / title / slug and its members: people, never roles or hunt types
        for k in ("name", "title", "slug"):
            if isinstance(v.get(k), str) and len(v[k]) < 60: words.update(w.lower() for w in re.findall(r"[A-Za-z]{4,}", v[k]))
        for m in v.get("members", []) if isinstance(v.get("members"), list) else []:
            if isinstance(m, dict):
                if isinstance(m.get("email"), str): emails.add(m["email"].lower())
                if isinstance(m.get("name"), str): words.update(w.lower() for w in re.findall(r"[A-Za-z]{4,}", m["name"]))
    for d in dirs:
        for f in sorted(os.listdir(d)):
            if f.endswith(".json") and not f.startswith("_"):
                words.add(f[:-5].lower()); person(json.load(open(os.path.join(d, f))))
    words -= {"owner", "guest", "dryrun", "member", "viewer", "upwork", "founder", "sprint", "investor", "funding", "application", "job", "cold", "apps", "send", "step", "runs",
              "hiring", "manager", "post", "eagle", "workspace"}
    for e in emails: words.add(e.split("@")[0].lower()) if len(e.split("@")[0]) >= 5 else None
    return words, emails


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--root", default=HERE); ap.add_argument("--deny-dir", action="append", default=[])
    a = ap.parse_args()
    words, emails = deny_words(a.deny_dir)
    wrx = re.compile(r"\b(" + "|".join(sorted(map(re.escape, words))) + r")\b", re.I) if words else None
    bad = []
    for root, dirs, files in os.walk(a.root):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for f in files:
            if f in SKIP_FILES or not f.endswith(TEXT): continue
            p = os.path.join(root, f)
            for n, line in enumerate(open(p, errors="replace").read().split("\n"), 1):
                for what, rx in RULES:
                    for m in rx.finditer(line):
                        if what == "email address" and OK_EMAIL.search(m.group(0)): continue
                        bad.append(f"{os.path.relpath(p, a.root)}:{n}: {what}: {m.group(0)[:60]}")
                if wrx:
                    m = wrx.search(line)
                    if m: bad.append(f"{os.path.relpath(p, a.root)}:{n}: private name: {m.group(0)}")
    print("\n".join(bad) if bad else "ok: no private data in the Eagle Eye server")
    sys.exit(1 if bad else 0)


main()
