#!/usr/bin/env python3
"""build.py: render this one-shot system's "how it works" page (Eagle Eye serves it at /oneshot/<key>/, the link on the
"One-shot system" chip; eagle-eye-v2 packages.ts oneShotPage). model.yaml -> archdiagram.py (Graphviz dot):
the --fragment is injected at <!--DIAGRAM--> of index.src.html -> index.html, and the full page -> diagram.html.
The pill on each box is the measured status, so the legend item archdiagram calls "changed by #issue" is renamed.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.environ.get("ARCHDIAGRAM") or "/srv/fleet-plugins/current/plugins/fleet-doctrine/skills/architecture-diagram/archdiagram.py"
LEGEND_OLD = '<b class="pl">#issue</b>changed by'
LEGEND_NEW = '<b class="pl">✓ live</b>status, measured'


def render(out, *flags):
    subprocess.run([sys.executable, R, os.path.join(HERE, "model.yaml"), "--out", out, *flags], check=True, capture_output=True, text=True)
    s = open(out).read().replace(LEGEND_OLD, LEGEND_NEW)
    open(out, "w").write(s)
    return s


tmp = os.path.join(HERE, ".frag.html")
frag = render(tmp, "--fragment")
os.remove(tmp)
render(os.path.join(HERE, "diagram.html"))
page = open(os.path.join(HERE, "index.src.html")).read()
assert "<!--DIAGRAM-->" in page, "index.src.html has no <!--DIAGRAM--> marker"
open(os.path.join(HERE, "index.html"), "w").write(page.replace("<!--DIAGRAM-->", frag))
print("wrote index.html diagram.html")
