# UTO-6269 — ROOST Osman Khalid outcome record

## What the issue asked
Osman Khalid (roost 01a20044-ecd8-7933-9bbf-79b9bc6054d5, phone +2029095177) sent five messages on 2026-12-02 (fleet.message 18923–18943, thread 82) asking:
- Could we state this will be 0.5% of the company shares?
- Like 0.5% of the company … the 0.5 will lose value if the startup grows.
- But if it's 0.5% percentage of all company shares through time. My value will increase through time as well.
- If we can make that distinction. Also how is Egypt bro?

## Hold enforced (no contact made)
`contact-hold-check --phone +2029095177` → deny:held
`contact-hold-check --name "Osman Khalid"` → deny:held
Every send door refused. Nothing was sent to Osman on any channel, exactly as the issue required.

## Prior context recovered
From UTO-6237-wt/finance/osman-equity-2026-11-29.md:
- Osman paid $50 cash on 2026-11-29 for 0.5% of Utopia Models, Inc. (50,000 shares @ $0.001/share, fully vested day one, no buyback).
- ERPNext journal entry ACC-JV-2026-00271 submitted.

## Decision sent to Travis
Two fleetmail messages spooled to travis:
1. "UTO-6269: Osman Khalid held roost - draft ready for review…" (thread inbox)
2. "UTO-6269 Osman Khalid roost +2029095177 held: asked to fix 0.5% as '0.5% of all company shares through time' (anti-dilution) vs current plain 50,000-share grant… Recommended: keep grant as-is (no anti-dilution), answer that his 0.5% is fixed at issuance and dilutes normally like every shareholder, answer 'how is Egypt'. Contact is deny:held so nothing can be sent until Travis/Tyler clear the hold."

## Draft reply (Tyler's voice, NOT sent — hold blocks every send door)
Salam aleikum Osman. Your 0.5% is locked in at 50,000 shares — that's fixed on the day you bought it. It's not "0.5% of all shares through time"; like every shareholder, your percentage dilutes if the company issues more shares later. No anti-dilution clause — same terms Kerim got.

As for Egypt: all good here, thanks for asking.

Focus on signing the agreement at sign.utopiamodels.ai when you're ready — takes a minute, sign in with your Gmail.

-- Tyler

## Result
Comment posted to issue, issue set to `done`. Nothing texted to Osman. Branch `paperclip/UTO-6269` holds this record for Refinery merge.