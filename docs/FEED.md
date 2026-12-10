# The feed

Eagle Eye polls one JSON document every 5 seconds (`feed` in `config.js`). Anything that can write this shape can
drive the screen: a cron job, a serverless function, a database view. `adapters/csv_feed.py` is the reference adapter.

```jsonc
{
  "updated": "2026-11-15T09:00:00Z",          // when your adapter measured it
  // funnel totals: every key named in config.js `stages` and `key4`, as top-level numbers
  "applied": 214, "replied": 31, "interviews": 7, "offers": 2,
  "leads": {                                   // one entry per ring-0 lane, keyed by the lane's `lk`
    "job_boards": {
      "sent": 214,                             // what you sent out (outer glyph ring)
      "answered": 31,                          // what came back (inner glyph ring)
      "status": "live",                        // live | partial | empty
      "reason": "...",                         // shown instead of numbers when status is empty (say WHY)
      "window": "last 30 days", "what": "...", "source": "...",   // shown in the lane's sheet
      "last_action": {"ts": "2026-11-15T08:41:00Z", "event": "applied"}   // freshness line
    }
  },
  "accounts": {                                  // one entry per ring-1 lane, keyed by the lane's `ak`
    "clients": {
      "rows": [{"name": "Northwind Labs", "lead": "referrals", "stage": "contract", "contracts": 1, "paid": "$4,800"}],
      "reason": "..."                          // shown when rows is empty
    }
  }
}
```

Rules the UI keeps, so your adapter should too:

- **Never send a zero you did not count.** A lane you cannot measure gets `"sent": null, "status": "empty"` and a
  `reason`; the screen shows the reason, dimmed, instead of a fake 0.
- **A failed measurement writes nothing.** Keep the last good document rather than replacing it with an empty one.

## Renamed in 0.2.0

`hunts` is now `leads`, `roosts` is now `accounts`, a row's `hunt` is now `lead`, and a lane's `hk`/`rk` in `config.js` are now
`lk`/`ak`. For 0.2.0 Eagle Eye still reads the old keys when the new ones are absent, so a feed written for 0.1.0 keeps working
unchanged. The old keys are removed in the next release: move your adapter to the new names now. See [CHANGELOG.md](../CHANGELOG.md).
