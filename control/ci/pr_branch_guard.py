#!/usr/bin/env python3
"""Every build opens a Paperclip task first (fleet#7949, Tyler card 12-05 ~18:45 Cairo).

A pull request merges only from a `paperclip/<IDENT>` branch (the Refinery's NATIVE_BRANCH: `paperclip/UTO-8147`), or,
when a session built it on its own branch, only when the title or body names the Paperclip task (`UTO-8147: ...`). Anything
else (`architect/post-research`, `eagle/foo`, `fresh72-1205` with no UTO in the title) is refused: file the task first
with `fleet-task start "<title>"`, which prints the branch to build on.

    python3 control/ci/pr_branch_guard.py --head paperclip/UTO-8147 --title "UTO-8147: ..."     # exit 0
    python3 control/ci/pr_branch_guard.py --head eagle/foo --title "fix foo"                    # exit 1, says why

In Actions it reads GITHUB_HEAD_REF and the PR title and body from the event (GITHUB_EVENT_PATH) when no flags are given.
GitHub rulesets need Pro on our private repos (UTO-8249), so the check is informational there; the merge itself is enforced
by the Refinery (paperclip-plugin/paperfleet/gitkit.py GitHubForge.merge) and fleet-merge-main, which run this same verdict.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

BRANCH = re.compile(r"paperclip/[A-Z][A-Z0-9]*-\d+")        # paperfleet/refinery.py NATIVE_BRANCH
TITLE = re.compile(r"\bUTO-\d+\b")
# GitHub's own bots open PRs no session built (dependency bumps); they carry no Paperclip task by design
BOT_HEADS = re.compile(r"(dependabot|renovate)/")


def verdict(head: str, title: str, body: str = "") -> tuple[bool, str]:
    head, title, body = (head or "").strip(), (title or "").strip(), body or ""
    if BRANCH.fullmatch(head):
        return True, f"head {head} is a Paperclip task branch"
    if m := TITLE.search(title):
        return True, f"title names Paperclip task {m.group(0)}"
    if m := TITLE.search(body):
        return True, f"body names Paperclip task {m.group(0)}"
    if BOT_HEADS.match(head):
        return True, f"head {head} is a dependency bot's"
    return False, (f"refused: head branch {head!r} is not paperclip/UTO-N and neither the title nor the body names a UTO-N. "
                   "Every build opens a Paperclip task first (fleet#7949): run `fleet-task start \"<title>\"`, build on "
                   "the branch it prints, or put the task's UTO-N in the PR title or body.")


def from_event() -> tuple[str, str, str]:
    head, title, body = os.environ.get("GITHUB_HEAD_REF", ""), "", ""
    path = os.environ.get("GITHUB_EVENT_PATH")
    if path and os.path.exists(path):
        with open(path) as f:
            pr = (json.load(f) or {}).get("pull_request") or {}
        head = head or (pr.get("head") or {}).get("ref", "")
        title, body = pr.get("title") or "", pr.get("body") or ""
    return head, title, body


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--head")
    ap.add_argument("--title")
    ap.add_argument("--body", help="the PR body; '-' reads it from stdin")
    a = ap.parse_args(argv)
    body = sys.stdin.read() if a.body == "-" else (a.body or "")
    head, title, body = (a.head, a.title or "", body) if a.head is not None else from_event()
    ok, why = verdict(head, title, body)
    print(why, file=sys.stdout if ok else sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
