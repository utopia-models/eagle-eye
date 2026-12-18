-- UTO-10904 phase 2, PR 5 (docs/features/hunt-types.md section 4.4): results per version, computed from CORE events only.
-- A send is attributed to the versions that existed when it went out (the event payload), so a video attached later does not rewrite a text-only send.
-- Supplemental events (class supplemental) are not read at all: a recorded or rendered video can never count as progress. Distinct hunts per count: a hunt that was sent twice, or whose
-- reply is on both the replies table and the tracker, counts once. security_invoker: row security by workspace applies to the reader.
-- Idempotent. Rollback: drop view version_results.
create or replace view version_results with (security_invoker = true) as
select h.workspace_id, h.hunt_type,
       (e.payload->>'build_version')::int as build_version,
       (e.payload->>'video_version')::int as video_version,
       count(distinct e.hunt_item_id) filter (where e.event in ('sent', 'applied')) as sends,
       count(distinct e.hunt_item_id) filter (where e.event = 'replied')              as replies,
       count(distinct e.hunt_item_id) filter (where e.event = 'interview')            as interviews,
       count(distinct e.hunt_item_id) filter (where e.event in ('call', 'call_booked')) as calls,
       count(distinct e.hunt_item_id) filter (where e.event = 'hired')                as hires
  from deal_events e join hunt_items h on h.id = e.hunt_item_id
 where e.class = 'core' and e.hunt_item_id is not null and h.deleted_at is null
 group by h.workspace_id, h.hunt_type, 3, 4;
do $$ declare r text; begin
  foreach r in array array['eagle_app', 'fleetops', 'nova_eagleeye'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('grant select on version_results to %I', r); end if;
  end loop;
end $$;
