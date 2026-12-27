# Changelog

## Unreleased

- **eagleeye.sh contrast**: the `[n]` numbers in the top and footer link lists read at AA on ivory (they were drawn at 70% opacity, 3.02:1; fleet#19180).

- **Install is private by default**: the installer no longer reads your folder or calls an AI unless you set `EAGLE_EYE_ONBOARD=1`
  (was on whenever `claude` was installed). `EAGLE_EYE_NO_RUN` is gone.
- **Release scrub**: removed a committed wrangler dev cache (it carried a developer's network location), the phone install log and
  the unrelated pilot results; the layout checker defaults to localhost.

- **eagleeye.sh/start**: Eagle Eye pre-built for a new user in three steps: pick the lead kinds you want, sign in with your email
  and a plan (stored on the signup row as `leads`), pay (Stripe Payment Link per plan from the worker vars `CHECKOUT_PRO` /
  `CHECKOUT_TEAM`, shown only when set), and book a call with Utopia. Linked from the home hero, Pricing and the nav (UTO-15583).
- **/start: buy leads or a custom system**: two more buttons on step 3 book a call with Utopia to buy leads (`c=eagle-eye-leads`) or
  have a custom system built (`c=eagle-eye-custom`); with an email filled in, the click stores `intent` (`self-serve`, `buy-leads`,
  `custom-system`) on the signup row, read back by `/api/waitlist/row` (UTO-15586).

## 0.2.0 (2026-12-10)

Hunts are now **Leads** and Roosts are now **Accounts**. Everything the old names covered keeps working for this release;
the old names are removed in 0.3.0.

### What moved

| Was (0.1.0) | Is (0.2.0) | Where |
| --- | --- | --- |
| `hunts` | `leads` | feed key ([docs/FEED.md](docs/FEED.md)) |
| `roosts` | `accounts` | feed key |
| `hunt` (on a roost row) | `lead` | feed row field |
| `hk` / `rk` | `lk` / `ak` | lane keys in `config.js` `pipes` |
| `HUNTS` / `ROOSTS`, `HUNT` / `ROOST` | `LEADS` / `ACCOUNTS`, `LEAD` / `ACCOUNT` | labels in the UI |
| `<laneBase>/hunt/<hk>`, `/roost/<rk>` | `<laneBase>/lead/<lk>`, `/account/<ak>` | lane page links (`lanePages: true`) |
| `eagleeye.sh/hunts`, `/hunts/data.json` | `eagleeye.sh/leads`, `/leads/data.json` | site pages |
| `eagleeye.sh/roosts`, `/roosts/data.json` | `eagleeye.sh/accounts`, `/accounts/data.json` | site pages |
| `adapters/csv_feed.py` output | writes `leads` and `accounts` | reference adapter |

### Compatibility for one release

- **Old feeds keep working.** The renderer reads `leads`/`accounts` first and falls back to `hunts`/`roosts`, a row's
  `lead` then `hunt`, and a lane's `lk`/`ak` then `hk`/`rk`. Nothing to change to upgrade; change your adapter at your pace.
- **Old links redirect.** `eagleeye.sh/hunts` and `/roosts` (and their `data.json`, `.js` and `.html` forms) answer
  `301` to the new URL, query string kept.
- **Removed in 0.3.0:** the old feed keys, old config keys and the old redirects.

The rename follows [Stripe's API versioning](https://stripe.com/blog/api-versioning): ship the new names, keep reading the old
ones for one release, say what moved.

## 0.1.0

First public release. People as one list with a lifecycle, Roosts and Clients as filtered views, and an opportunities table.
