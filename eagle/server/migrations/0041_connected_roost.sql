-- First reply = roost (the owner card 12-04, fleet#8028, fleet#8025). Copied from HubSpot's lead status "Connected":
-- the moment a two-way conversation has happened (they replied, or a call was held) the lead is Connected and leaves the cold
-- list. Here: the person moves to Roosts and the hunt closes with stage 'roosted' (linked to the roost, as roost_item does).
--
-- The rule runs in the database so EVERY writer obeys it (the Upwork reply watch, upwork_reply.py, ingest.ts, POST /rest/events,
-- booking-intake) with no new process:
--   * a reply row (replies insert) that is a real answer: outcome null/positive/neutral/hired (never bounce, negative,
--     unsubscribe, and never 'booked': a booking is not a call held);
--   (a reply_status flip alone does not connect: the reply row carries the outcome, and a "no thanks" must not roost; fleet test roosts.test.ts)
--   * a held call: an events row 'booking.meeting_ended' with status ended (booking-intake, Cal.com MEETING_ENDED) or 'call.held'.
-- roosts.kind stays Twenty's relationship (roost_kind_sync.py rewrites it every 15 min); Connected is its own fact,
-- roosts.connected_at / connected_via, and a connected roost shows in Roosts whatever its kind (src/roosts.ts).
-- The rule never fails the write that fired it: an error is a WARNING in the Postgres log and the reply is still stored.
-- Rollback: drop trigger replies_connect on replies; drop trigger events_connect on events;
--   drop function connect_on_reply, connect_on_held_call, connect_item, connect_roost;
--   alter table roosts drop column connected_at, drop column connected_via;
alter table roosts add column if not exists connected_at timestamptz;
alter table roosts add column if not exists connected_via text;

-- The person's roost is stamped Connected (first time wins) and every open hunt of that person closes as roosted.
create function connect_roost(p_roost uuid, p_via text, p_at timestamptz, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v roosts; it record;
begin
  select * into v from roosts where id = p_roost and deleted_at is null for update;
  if v.id is null then return null; end if;
  if v.connected_at is null then
    update roosts set connected_at = coalesce(p_at, now()), connected_via = p_via, updated_at = now() where id = p_roost;
    insert into events (workspace_id, roost_id, type, actor, data)
    values (v.workspace_id, p_roost, 'roost.connected', p_actor, jsonb_build_object('via', p_via, 'at', coalesce(p_at, now()), 'rule', 'connected'));
  end if;
  for it in select id, hunt_type, target from hunt_items
      where workspace_id = v.workspace_id and deleted_at is null and stage not in ('roosted', 'passed')
        and ((v.person_id is not null and person_id = v.person_id) or id in (select item_id from replies where roost_id = p_roost and item_id is not null))
  loop
    update hunt_items set stage = 'roosted', roost_id = p_roost where id = it.id;
    insert into events (workspace_id, item_id, roost_id, type, actor, data)
    values (v.workspace_id, it.id, p_roost, 'item.roosted', p_actor,
            jsonb_build_object('kind', v.kind, 'hunt_type', it.hunt_type, 'target', it.target, 'rule', 'connected', 'via', p_via));
  end loop;
  return p_roost;
end $$;

-- A hunt item that got a reply or a held call: find the person's roost (a reply already filed under one, else the item's
-- person, else its company), create a prospect roost when there is none, then connect it (which closes the item).
create function connect_item(p_item uuid, p_via text, p_at timestamptz, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v hunt_items; v_roost uuid; v_person uuid;
begin
  select * into v from hunt_items where id = p_item for update;
  if v.id is null or v.deleted_at is not null or v.stage = 'passed' then return null; end if;
  v_roost := v.roost_id;
  if v_roost is null then
    select r.roost_id into v_roost from replies r join roosts x on x.id = r.roost_id and x.deleted_at is null
      where r.item_id = p_item and r.roost_id is not null order by r.received_at limit 1;
  end if;
  if v_roost is null and v.person_id is not null then
    select id into v_roost from roosts where workspace_id = v.workspace_id and person_id = v.person_id and deleted_at is null limit 1;
  end if;
  if v_roost is null and v.person_id is null and v.company_id is not null then
    select id into v_roost from roosts where workspace_id = v.workspace_id and company_id = v.company_id and person_id is null and deleted_at is null limit 1;
  end if;
  if v_roost is null then
    v_person := v.person_id;
    if v_person is null and v.company_id is null then   -- an anonymous Upwork client: the person is the hunt's own name until Twenty knows him
      insert into people (workspace_id, full_name) values (v.workspace_id, v.target) returning id into v_person;
      update hunt_items set person_id = v_person where id = p_item;
    end if;
    insert into roosts (workspace_id, person_id, company_id, kind, source_item_id, origin, stage)
    values (v.workspace_id, v_person, v.company_id, 'prospect', p_item, v.hunt_type, 'prospect: connected (' || p_via || ')')
    returning id into v_roost;
  end if;
  if v.stage <> 'roosted' then
    update hunt_items set stage = 'roosted', roost_id = v_roost where id = p_item;
    insert into events (workspace_id, item_id, roost_id, type, actor, data)
    values (v.workspace_id, p_item, v_roost, 'item.roosted', p_actor,
            jsonb_build_object('hunt_type', v.hunt_type, 'target', v.target, 'rule', 'connected', 'via', p_via));
  end if;
  perform connect_roost(v_roost, p_via, p_at, p_actor);
  return v_roost;
end $$;

create function connect_on_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor jsonb := jsonb_build_object('name', 'connected-rule', 'source', 'SYSTEM', 'reply', new.id);
begin
  if coalesce(new.outcome, '') in ('bounce', 'negative', 'unsubscribe', 'booked') then return null; end if;
  begin
    if new.item_id is not null then perform connect_item(new.item_id, 'reply', new.received_at, actor);
    else perform connect_roost(new.roost_id, 'reply', new.received_at, actor);
    end if;
  exception when others then raise warning 'connected rule (reply %): %', new.id, sqlerrm;
  end;
  return null;
end $$;
create trigger replies_connect after insert on replies for each row execute function connect_on_reply();

create function connect_on_held_call() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor jsonb := jsonb_build_object('name', 'connected-rule', 'source', 'SYSTEM', 'event', new.id);
begin
  if new.type = 'call.held' or (new.type = 'booking.meeting_ended' and new.data->>'status' = 'ended') then
    begin
      if new.item_id is not null then perform connect_item(new.item_id, 'held_call', new.at, actor);
      elsif new.roost_id is not null then perform connect_roost(new.roost_id, 'held_call', new.at, actor);
      end if;
    exception when others then raise warning 'connected rule (event %): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
create trigger events_connect after insert on events for each row
  when (new.type in ('call.held', 'booking.meeting_ended')) execute function connect_on_held_call();

grant execute on function connect_item(uuid, text, timestamptz, jsonb), connect_roost(uuid, text, timestamptz, jsonb) to eagle_app;


-- Every reply and held call already on record gets the same rule (fleet#8028).
select connect_item(i.id, 'reply',
         (select min(r.received_at) from replies r where r.item_id = i.id and coalesce(r.outcome, '') not in ('bounce', 'negative', 'unsubscribe', 'booked')),
         '{"name": "0041 backfill", "source": "SYSTEM"}'::jsonb)
  from hunt_items i
 where i.deleted_at is null and i.stage not in ('roosted', 'passed')
   and exists (select 1 from replies r where r.item_id = i.id and coalesce(r.outcome, '') not in ('bounce', 'negative', 'unsubscribe', 'booked'));
select connect_roost(r.roost_id, 'reply', min(r.received_at), '{"name": "0041 backfill", "source": "SYSTEM"}'::jsonb)
  from replies r where r.roost_id is not null and coalesce(r.outcome, '') not in ('bounce', 'negative', 'unsubscribe', 'booked')
 group by r.roost_id;
select connect_roost(e.roost_id, 'held_call', min(e.at), '{"name": "0041 backfill", "source": "SYSTEM"}'::jsonb)
  from events e where e.roost_id is not null and e.type = 'booking.meeting_ended' and e.data->>'status' = 'ended'
 group by e.roost_id;
