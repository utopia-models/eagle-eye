-- Eagle Live rename (the owner 12-13: Vizier deleted entirely): the stored data names follow.
--   events (append-only): no stored row carries kind vizier_queued (counted 0 on 12-13), so only the writer/reader name changes in code.
--   leads.details keys     vizier_slot, vizier_queued_at  -> eagle_live_slot, eagle_live_queued_at
-- Readers (feed.ts, v2.ts, lead_sources.ts, events.ts KINDS) change in the same rollout. Idempotent: a second run matches nothing.
-- Prior art: Parallel Change, https://martinfowler.com/bliki/ParallelChange.html
update leads
   set details = (details - 'vizier_slot' - 'vizier_queued_at')
       || case when details ? 'vizier_slot' then jsonb_build_object('eagle_live_slot', details->'vizier_slot') else '{}'::jsonb end
       || case when details ? 'vizier_queued_at' then jsonb_build_object('eagle_live_queued_at', details->'vizier_queued_at') else '{}'::jsonb end
 where details ?| array['vizier_slot', 'vizier_queued_at'];
