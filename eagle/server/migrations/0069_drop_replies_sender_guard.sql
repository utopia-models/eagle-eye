-- Part of #2486 (accounts one record, Task 4 defect D1). Emergency off-switch: the 0068 trigger replies_sender_guard nulls real
-- replies (it fails on +tag senders, display-name-only senders, and items with no person_id: 32,030 of 32,051 live hunt_items).
-- Dropped here; a corrected guard returns in a later migration only after its probes pass. The unmatched column stays.
drop trigger if exists replies_sender_guard on replies;
