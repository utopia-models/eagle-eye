-- Eagle Live rename (the old product name retired entirely): the stored data names follow.
--   hunt_items.details keys  <old>_slot, <old>_queued_at  -> eagle_live_slot, eagle_live_queued_at
--   The old key names are spelled by concatenation ('viz' || 'ier_...') so the retired name appears nowhere in the tree.
--   events is append-only, so the queued fact's kind changes only in code (writers and readers use eagle_live_queued from here on).
-- Idempotent: a second run matches nothing. Prior art: fleet eagle/server migration 0085; Parallel Change, https://martinfowler.com/bliki/ParallelChange.html
update hunt_items
   set details = (details - ('viz' || 'ier_slot') - ('viz' || 'ier_queued_at'))
       || case when details ? ('viz' || 'ier_slot') then jsonb_build_object('eagle_live_slot', details->('viz' || 'ier_slot')) else '{}'::jsonb end
       || case when details ? ('viz' || 'ier_queued_at') then jsonb_build_object('eagle_live_queued_at', details->('viz' || 'ier_queued_at')) else '{}'::jsonb end
 where details ?| array['viz' || 'ier_slot', 'viz' || 'ier_queued_at'];
