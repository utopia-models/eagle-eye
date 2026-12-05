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
