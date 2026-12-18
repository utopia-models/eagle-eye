-- the owner card 12-09 ("Why is roost a hunt schema?"): a roost is a client relationship (Domain roosts, table `roosts`), not a hunt type.
-- The hunt types are exactly upwork (the freelance marketplace lane), founder, cold_apps (the default; contract platforms fold into it) and investor (parked).
-- The default (cold_apps) and the parked type (investor) are code (DEFAULT_TYPE, PARKED_TYPES in src/hunt_types.ts), not columns: a new workspace is seeded after migrations run.
-- Idempotent. 0049 is applied history and is not edited; this file undoes its roost rows.
-- hunt_items typed roost on live when written: 0 (nothing to re-home; the roost relationships live in `roosts`, 26 rows, untouched).
-- Rollback: re-run the roost parts of 0049 (hunt_types row per workspace, type_versions seed rows, the check constraints with 'roost').

-- ---- 1. hunt_items that still carry a roost or contract-platform type: roost -> no hunt type is impossible (the column is not null), so a roost-typed hunt row is
--         re-typed cold_apps (it is a post we found, not a client); contract platforms fold into cold_apps. Zero rows on live; kept so a stale database converges.
do $$ begin
  update hunt_items i set hunt_type = 'cold_apps', hunt_type_id = c.id
    from hunt_types c
   where c.workspace_id = i.workspace_id and c.key = 'cold_apps' and c.deleted_at is null
     and i.hunt_type in ('roost', 'contract', 'contracts', 'contract_platform');
end $$;

-- ---- 2. drop the roost registry rows (hunt_types) unless a row still references one, and the contract-platform type rows if any exist (folded above)
delete from hunt_types t where t.key in ('roost', 'contract', 'contracts', 'contract_platform')
  and not exists (select 1 from hunt_items i where i.hunt_type_id = t.id);

-- ---- 3. the video kind check no longer names the roost teardown: that is a video type of the roosts domain (docs/features/video-types.md), not of a hunt type
alter table hunt_types drop constraint if exists hunt_types_video_kind_check;
alter table hunt_types add constraint hunt_types_video_kind_check
  check (video_kind is null or video_kind in ('hunt_vsl_upwork','hunt_vsl_founder','hunt_vsl_cold_apps'));

-- ---- 4. type_versions: remove the roost rows (the guard trigger forbids deleting history, so it is off for this one statement) and narrow the check
alter table type_versions disable trigger type_versions_guard;
delete from type_versions where hunt_type = 'roost';
alter table type_versions enable trigger type_versions_guard;
alter table type_versions drop constraint if exists type_versions_hunt_type_check;
alter table type_versions add constraint type_versions_hunt_type_check check (hunt_type in ('upwork','founder','cold_apps','investor'));
