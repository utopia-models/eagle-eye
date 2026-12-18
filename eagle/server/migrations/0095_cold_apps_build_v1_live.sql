-- fleet-y7wraz.20 (ledger ask 3788): the cold applications one-shot build v1 goes live. 0049 seeded it as draft; docs/hunt-types/cold_apps/build-v1.md
-- is the spec of record (oneshot/founder/apply_engine.py, ats_apply.py), and the sender has been submitting to it. Only status moves (live_at is set by the trigger);
-- the one-live-per-(type, kind) index holds because legacy v0 is not 'live'. Applications submitted from now on are stamped build_version = 1.
-- Verify: verify/0095. Revert: revert/0095.
SET LOCAL lock_timeout = '20s';
update type_versions set status = 'live' where lead_source = 'cold_apps' and kind = 'build' and version = 1 and status = 'draft';
