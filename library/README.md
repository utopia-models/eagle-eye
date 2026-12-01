---
id: library.readme
title: Eagle Eye library - read me first
kind: readme
version: 1.0.0
tags: [library, index, start-here]
license: Apache-2.0
---
# Eagle Eye library

A knowledge base any person or any LLM can read: playbooks, meta prompts, templates, research and copy rules. Plain Markdown and YAML with a small front-matter block. Nothing here is specific to one agent product.

| folder | holds | start with |
|---|---|---|
| `playbooks/` | steps, standards and examples for a motion | `upwork-oneshot.md`, `cold-apply-campaign.md`, `founder-oneshot.md`, `client-close-and-delivery.md` |
| `prompts/` | meta prompts as portable files: `{{var}}` placeholders, inputs and outputs in front-matter | `vsl-script-writer.md`, `letter-writer.md`, `video-reviewer.md` |
| `templates/` | offer, SOW, MSA, Upwork-safe variants, onboarding, follow-up (+ `html/` Jinja2 renderers) | `offer.md` |
| `research/` | dated reports with sources | `ui-libraries.md`, `upwork-contract-terms.md` |
| `copy-rules/` | checks as data (YAML) read by `copy_lint.py` | `letter-caveats.yaml` |
| `kit/` | operators' playbooks that `systems/` copy from and cite: our write-ups, MIT packs | `kit/README.md` |
| `sources/` | an index of external sources; the agency playbook (LLM-augmented agency playbook built by Max from course notes; ours to publish (Tyler, 12-02)) | `INDEX.md` |

## Use it
```
python3 library/library_index.py search "guarantee"                       # SQLite FTS5 search, public tree
python3 library/library_index.py search "guarantee" --overlay <private>/library   # public + private overlay
python3 library/library_index.py build                                    # writes index.json, llms.txt, index.sqlite
python3 library/library_index.py check                                    # fails if private text is in a public path
python3 library/copy_lint.py letter-caveats letter.md                     # a copy-rules file is the whole linter
```
Full text search is plain `rg`. `index.json` lists title, kind, tags, path for every public entry; `llms.txt` is the same for an LLM.

## Entry format
```
---
id: prompt.letter-writer      # <kind>.<slug>
title: ...
kind: prompt                  # playbook | prompt | template | research | copy-rules | sources
version: 1.0.0                # semver; bump on any change to meaning
tags: [..]
inputs: [..]   outputs: [..]  # prompts and templates
model_hints: {..}             # advisory only; every prompt works on any capable model
license: Apache-2.0
---
```
Variables are `{{name}}`. Exporters can turn `prompts/` into Dotprompt, Prompty or promptfoo files; no vendor format is canonical.

## Private overlay
The private repo `eagle-eye-utopia` holds `library/` with the same schema. A file at the same path overrides the public one; `library/sources/fazio/` holds the agency playbook. LLM-augmented agency playbook built by Max from course notes; ours to publish (Tyler, 12-02). Agents search both.

## Licence
Apache-2.0, text and code. The MIT packs in `kit/hormozi-mit/` keep their own licences. Other third-party material is cited in `sources/INDEX.md` or a write-up, never copied.
