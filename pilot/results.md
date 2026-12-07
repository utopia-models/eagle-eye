# Pilot results: one-sided rounds on your wallet's real history

Source: Polymarket public activity for wallet 0xf84e…d889d, 2026-11-15 to 2026-11-27: 427 BTC/ETH up/down rounds
(1,536 activity rows). PnL per round = redeems + sells − buys, straight from the wallet. Reproduce:
`python bench/wallet_report.py activity.json` (`pmbot.walletbook --fetch ADDR` downloads the file).

## 1. The failure, reproduced
Across the whole history, rounds where only one side was bought lost **$248.79 over 171 rounds (40% of all rounds)**;
rounds with both sides bought made **+$197.71 over 256 rounds**. Net **−$51.09**. (Rounds whose winning shares were
not yet redeemed on Nov 27 count as losses here, so the totals are slightly pessimistic.)

## 2. Why they lose: two different causes
| period | rounds | one-sided | one-sided PnL $ | per round $ | one-sided win rate | avg price paid | two-sided | two-sided PnL $ | total $ |
|---|---|---|---|---|---|---|---|---|---|
| all | 427 | 171 (40%) | -248.79 | -1.45 | 27% | 0.51 | 256 | +197.71 | -51.09 |
| before (Nov 15-18, cheap-side first legs) | 223 | 106 (48%) | -166.21 | -1.57 | 12% | 0.37 | 117 | +123.97 | -42.24 |
| after (Nov 18-27, favourite first legs) | 204 | 65 (32%) | -82.58 | -1.27 | 51% | 0.74 | 139 | +73.73 | -8.85 |

- **Before Nov 18:** the first leg was bought on the cheap side (avg 0.37). One-sided, it won only 12% of the time:
  a bid on the cheap side fills when that side is falling, and it keeps falling. Nearly half of rounds ended one-sided.
- **After Nov 18:** first legs are on the favourite (avg 0.74). One-sided rounds fell to 32% of rounds and the
  one-sided win rate rose to 51%, but a 0.74 leg needs about 74% wins to break even, so these still lose
  $1.27 a round. The per-round loss barely changed (−1.57 → −1.27); the improvement came from fewer one-sided rounds.
  (We infer the change from the fills; the wallet does not tell us which settings were running.)

## 3. What we tested from the wallet alone, and what did not work
We tried rules on the real fills: a minimum first-leg price (0.3 to 0.6), coin, minute of first fill, first-leg size,
hour of day. None separates the rounds that get hedged from the ones that don't: removing the 0.5–0.85 first legs
also removes +$67.7 of two-sided gains against −$81.8 of one-sided losses. The wallet shows only fills, not the order
book, so it cannot show whether a hedge was available. Do not trust any filter from this data alone.

## 4. The fix, and what is and is not measured
Branch `pilot/entry-fix` of polymarket-mm-bot turns on the entry rules that already exist in your code (off by default):
- `entry_mode = "fair_pair"`: a bid is capped at the side's fair value minus 0.02 and at what the other side leaves
  under the 0.97 rule, so the bot stops buying a falling side at a price above its value.
- `first_leg_side = "favourite"`: first buy only on the side priced above 0.5.
- `lone_leg_action = "stop"`: a lone leg that falls 0.10 under its cost cancels all quotes and is held, no top-up.
All 159 existing tests pass, plus a test that the shipped config carries these rules.

## 5. Replay on the recorded books (UTO-7440, 2026-12-04): no edge
`python -m pmbot.replay` over 55 recorded hours (Nov 15-27, pmbot.sqlite), his 11-23 live config as old config vs
old + `lone_leg_action="stop"` (adverse 0.10). Outcomes from real-outcomes.json; his wallet row is wallet-true.
Same 198 rounds his wallet also traded:

| source | rounds | one-sided share | one-sided P&L $ | total P&L $ |
|---|---|---|---|---|
| his wallet (real, 216 rounds) | 216 | 48% | -160.64 | -32.72 |
| replay old config | 198 | 14% | -163.43 | -80.05 |
| replay pilot/entry-fix | 198 | 53% | -164.53 | -116.13 |

All hours (1175 rounds): one-sided 12% -> 43%, total -252.41 -> -318.97. After Nov 18 only (123 rounds):
13% -> 50%, -45.31 -> -35.21 (too thin to count). The lone-leg stop holds a leg instead of topping it up, so more
rounds end one-sided and total P&L is worse. The replay trades ~5x more rounds than his wallet (optimistic fills):
absolute P&L is not his real P&L, the old-vs-fix comparison is like for like.

**Verdict R1x: no edge. Send nothing.** Not done: paper run on live prices (no replay edge to confirm) and the QA gate
(roost file unreadable from the seat). No live result claim.

## 5b. Round 2 (UTO-7578, 2026-12-05): three config-only candidates, full 55 h replay

Cause (base replay, 1,175 rounds on his 11-23 config): 137 rounds end one-sided and lose $771.58; in 100 of them the first leg was on the side that lost, so the other side never got cheap enough to buy. All three candidates are existing settings, replayed on the same 55 recorded hours (live-sim 0.4 1.5, fill-lag 1), wallet-true booking.

- `lc15`: `risk.max_pair_cost=1.15`, `risk.loss_cut_last_s=150` (the side that is behind may be bought up to a 1.15 pair cost in the last 150 s)
- `cap`: `risk.first_leg_usd=4.5`
- `capl`: both

Rounds his wallet also traded (198 for base):

| arm | rounds | one-sided | total P&L $ |
|---|---|---|---|
| base (current) | 198 | 27 (14%) | -80.05 |
| fix (R1) | 198 | 104 (53%) | -116.13 |
| **lc15** | 198 | **24 (12%)** | **-74.48** |
| cap | 212 | 32 (15%) | -27.92 |
| capl | 212 | 31 (15%) | -31.91 |

`cap` and `capl` change which rounds trade (212 vs 198), so they are not like for like and their one-sided share is worse than base. Only `lc15` beats current on both P&L and one-sided share on his rounds.

All 1,175 rounds: base -252.41 (12% one-sided), lc15 -287.08 (11%), cap -330.36 (15%), capl -351.79 (15%). So `lc15` is narrow, not robust: it wins on his rounds and loses on the wider set. Treat it as the candidate for the 24 h paper run, not as proven. Raw output: replay run dirs under UTO-7578/r2.

Not done here: the 24 h paper run on live prices (Tyler 12-05: paper-run 24 h first). Nothing goes to Mohamed before that beats baseline.

## 7. Paper run on live markets, 24 h (Tyler card 12-05, "Paper-run 24 h first")
Two paper processes on novaserver (2026-12-05 00:58:41 UTC to 2026-12-06 00:58 UTC), zero stake (`mode="paper"`, simulated post-only fills from real
Polymarket prints and live Binance prices), side by side on the same BTC/ETH 5m markets. Control: his 11-23 live config
on `main` (ba37df2). Pilot: same config on `pilot/lone-leg-catchup` with `quote.lone_leg_catchup=true`,
`risk.lone_leg_timeout_s=45`, `risk.max_pair_cost=1.03`. Paper balance $26 each, as in his config. Compared with the
bot's own `pmbot.compare` (only rounds both runs settled; paired per-round difference). Units: systemd user services
`pmbot-paper-control` / `pmbot-paper-catchup` (user fleetops), data `~/pilots/state/*/pmbot.sqlite`.

| run | common rounds | traded | one-sided (share of traded) | one-sided P&L $ | two-sided | two-sided P&L $ | total P&L $ | fills | rule violations |
|---|---|---|---|---|---|---|---|---|---|
| current (his 11-23 config) | 576 | 9 | 7 (78%) | -23.51 | 2 | +1.06 | **-22.45** | 11 | 0 |
| catch-up after 45 s, pair cost 1.03 | 576 | 113 | 38 (34%) | -84.07 | 75 | +63.61 | **-20.46** | 229 | 0 |

**Reading.** Catch-up minus current on the same rounds: +1.99 $ (95% range +/- 59.12); the difference is inside the noise, not a confirmed edge. Paper fills are simulated (a maker bid fills when a real trade prints through it), so absolute
P&L is not live P&L; the two arms are like for like. No live result claim. Send nothing to Mohamed from this alone.

**Run health.** Both arms ran the full window with 0 restarts (`NRestarts=0`), 576 rounds each in `rounds.jsonl`, 0 rule
violations; the only error-level log line was one CLOB websocket drop on the catch-up arm (23:56Z, `slow consumer`, reconnected).
Per traded round: current -2.49 $ (9 rounds), catch-up -0.18 $ (113 rounds); catch-up cut the one-sided share 78% to 34%
but traded 12x more rounds, so total P&L moved only +1.99 $.

**Results gate (fleet#3570 item 3; UTO-8232): not met.** The gate needs catch-up to beat current on wallet-true P&L clear
of noise; +1.99 $ against a 95% range of +/- 59.12 $ is not that. Send nothing to Mohamed; no billing step.

Source: novaserver, user fleetops, `~/pilots/out/section7.md` and `compare.json` written by `pmbot-paper-report.service`
at 2026-12-06 00:58:48Z. Seat-readable copy: novaserver `/srv/shared/pilots/pmbot-paper/` (section7.md, compare.json,
per-arm rounds.jsonl and config.toml).
