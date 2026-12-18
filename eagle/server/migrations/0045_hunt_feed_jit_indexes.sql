-- fleet#11600: pg_stat_statements showed the hunt feed selects (feed.ts LIGHT_SQL and the upwork lane) at 3-5 s per call on ~20k rows.
-- EXPLAIN (ANALYZE) on the live DB: JIT compile took 3.8 s of a 6.2 s run (the correlated subplans inflate the plan cost past jit_above_cost=100000);
-- with jit off the same query runs in 0.5-0.8 s. JIT only pays off on long analytic scans, never on these OLTP feeds, so turn it off for this database.
do $$ begin execute format('alter database %I set jit = off', current_database()); end $$;
-- 16.6k of 19.8k hunt_items carry details.reject_reason; every feed filters `not (details ? 'reject_reason')`, which detoasted the jsonb of every row.
-- An expression index (with its own planner statistics) lets the feed read only the ~3k live rows.
create index if not exists hunt_items_rejected_idx on hunt_items ((details ? 'reject_reason')) where deleted_at is null;
-- the feed counts first/last reply per item with a correlated subquery; replies had no item_id index (seq scan per row).
create index if not exists replies_item_idx on replies (item_id, received_at);
