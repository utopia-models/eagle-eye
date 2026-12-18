-- UTO-11562: 0040's writer plus the seventh step li_dm_vsl (the Founder Hunt VSL follow-up DM, 3 days after li_dm; a supplement, nothing waits on it). Only the step list changed.
-- UTO-7000 (founder L-14): the five-minute prepare lane runs as `upwork`, which can read touches/hunt_items but cannot insert or delete (row security forces a policy per
-- table, and 0031's rule is: no blanket writer policy, give the pipeline a function that does exactly one job). oneshot_prepare_sequence writes the six PREPARED touches
-- of one founder job (queued, details.prepared) and the hunt item's details.sequence. It sends nothing, touches only a hunt item that is the hunt_id of a founder
-- oneshot_jobs row, accepts only the six L-14 steps on email/linkedin, never recreates a step that already has a row (sent or cancelled stays so: a stop stays stopped), and
-- keeps a queued touch's due_at (the sequence start is fixed by the first preparation: details.sequence_start).
create or replace function oneshot_prepare_sequence(p_item uuid, p_start timestamptz, p_seq jsonb, p_touches jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  t jsonb; ws uuid; n integer := 0; ex touches%rowtype;
begin
  select h.workspace_id into ws from hunt_items h
    where h.id = p_item and h.deleted_at is null
      and exists (select 1 from oneshot_jobs j where j.hunt_id = h.id and j.kind = 'founder');
  if ws is null then
    raise exception 'oneshot_prepare_sequence: % is not a founder hunt item', p_item;
  end if;
  if jsonb_typeof(p_seq) <> 'array' or jsonb_typeof(p_touches) <> 'array' then
    raise exception 'oneshot_prepare_sequence: sequence and touches must be arrays';
  end if;
  update hunt_items set
    details = jsonb_set(jsonb_set(coalesce(details, '{}'::jsonb), '{sequence}', p_seq), '{sequence_start}', coalesce(details->'sequence_start', to_jsonb(p_start))),
    updated_at = now()
  where id = p_item and (details->'sequence' is distinct from p_seq or details->'sequence_start' is null);
  for t in select * from jsonb_array_elements(p_touches) loop
    if t->>'step' not in ('e1','li_connect','e2','li_engage','e3','li_dm','li_dm_vsl') or t->>'channel' not in ('email','linkedin')
       or coalesce(t->'details'->>'prepared', '') <> 'true' then
      raise exception 'oneshot_prepare_sequence: refused touch %', t->>'step';
    end if;
    select * into ex from touches where item_id = p_item and step = t->>'step' and coalesce(details->>'prepared', '') = 'true' order by created_at limit 1;
    if not found then
      insert into touches (workspace_id, item_id, channel, sent_at, status, step, due_at, details)
      values (ws, p_item, t->>'channel', now(), 'queued', t->>'step', (t->>'due_at')::timestamptz, t->'details');
      n := n + 1;
    elsif ex.status = 'queued' and ex.details is distinct from (ex.details || (t->'details')) then
      update touches set details = details || (t->'details') where id = ex.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function oneshot_prepare_sequence(uuid, timestamptz, jsonb, jsonb) from public;
do $$ declare w text; begin
  foreach w in array array['upwork','architect','eagle'] loop
    if exists (select 1 from pg_roles where rolname = w) then
      execute format('grant execute on function oneshot_prepare_sequence(uuid, timestamptz, jsonb, jsonb) to %I', w);
    end if;
  end loop;
end $$;
