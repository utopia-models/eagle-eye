-- UTO-1970 step 8c: review.ts droppedRows() (`details->>'reject_reason' ilike 'Dropped at intake%'`, last 7 days) seq-scanned hunt_items (33k rows, jsonb detoast):
-- 505 ms per call by EXPLAIN ANALYZE, 30k calls at 1.9 s mean in pg_stat_statements on Ra. A partial index on the same predicate: 0.19 ms. Created live with CREATE INDEX CONCURRENTLY.
create index if not exists hunt_items_dropped_intake_idx on hunt_items (signal_at desc, id) where deleted_at is null and (details->>'reject_reason') ilike 'Dropped at intake%';
