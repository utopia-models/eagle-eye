-- Part of #11917 (leads phase 4): ANY reply cancels every queued touch for that lead, on every channel and lane.
-- Why fu_1 fired on River and Touchmark (replied 11-21, fu_1 sent 11-24): the reply ingestor files a reply under the person's
-- ROOST (replies.roost_id, item_id null), but the stop rule only counted replies.item_id = the touch's item. A roost-only reply
-- never matched, so the queued follow-ups survived. Fix at the one common point: a trigger on replies insert (security definer,
-- like connect_on_reply) cancels the lead's queued touches whichever column the reply was filed under. A lead = the same item,
-- or any item sharing the reply's roost, person or company. A bounce is not a reply and stops nothing here (followups already
-- cancel on a failed email).
create function lead_item_ids(p_ws uuid, p_item uuid, p_roost uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with seed as (
    select i.person_id, i.company_id, i.roost_id from hunt_items i where i.id = p_item and i.workspace_id = p_ws
    union all
    select r.person_id, r.company_id, r.id from roosts r where r.id = p_roost and r.workspace_id = p_ws
  )
  select i.id from hunt_items i, seed s
   where i.workspace_id = p_ws and i.deleted_at is null
     and (i.id = p_item
          or (s.roost_id is not null and i.roost_id = s.roost_id)
          or (s.person_id is not null and i.person_id = s.person_id)
          or (s.person_id is null and s.company_id is not null and i.company_id = s.company_id and i.person_id is null))
$$;

create function cancel_queued_on_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.outcome, '') = 'bounce' then return null; end if;
  update touches t set status = 'cancelled',
         details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('reason', 'reply received (' || coalesce(new.outcome, 'unclassified') || ')', 'reply', new.id)
   where t.status in ('queued', 'drafted') and t.item_id in (select lead_item_ids(new.workspace_id, new.item_id, new.roost_id));
  return null;
end $$;
create trigger replies_cancel_queued after insert on replies for each row execute function cancel_queued_on_reply();

-- one-time backfill: queued touches whose lead already replied
-- (the lead set of every reply is MATERIALIZED once: the same query written as `t.item_id in (select lead_item_ids(...) from replies)` made the planner
-- re-run the function per touch row and held the touches/replies locks for 35+ minutes on 12-10, jamming every Eagle Eye writer; UTO-12689.)
create temp table _replied_leads on commit drop as
  select distinct lead_item_ids(r.workspace_id, r.item_id, r.roost_id) as id from replies r where coalesce(r.outcome, '') <> 'bounce';
update touches t set status = 'cancelled',
       details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('reason', 'reply received (backfill 0057)')
 where t.status in ('queued', 'drafted') and t.item_id in (select id from _replied_leads);
