-- UTO-10904 phase 2, PR 4 (docs/features/hunt-types.md sections 6.1, 10.4): the writers stamp versions and write events.
-- ONE place, the database, so no writer (the Upwork sender, the funnel, the render stages, the viewer worker, a python script, a hand fix) can forget: a row written to touches, replies,
-- proposal_tracker_event, oneshot_jobs, oneshot_versions or a hunt's vsl_stage / application writes the hunt's event and stamps its version, as one fact each.
--   core events      (class core):         built, applied, sent, viewed, replied, interview, hired, paid       -> the status and version_results read these
--   supplemental     (class supplemental): video.recorded, video.rendered, video.sent, video.opened            -> a record beside the timeline, never read by a status
-- A send never reads a video: `sent` is written from the touch alone; its payload carries the versions that exist at that moment (a video attached later does not rewrite it).
-- Every function is SECURITY DEFINER (the writers' roles cannot write deal_events), idempotent on (workspace_id, source, ref), and never raises: a failure here is a warning, it must not fail the send or the render.
-- Idempotent. Rollback: drop trigger hunt_event_* on each table; drop function hunt_event_*, hunt_event, type_stamp.

-- the version a thing made now gets: the live one, else 0 (legacy); null when the type has no such kind (investor has no video). Same rule as src/type_registry.ts stampVersion.
create or replace function type_stamp(p_type text, p_kind version_kind) returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from type_versions where hunt_type = p_type and kind = p_kind)
              then coalesce((select version from type_versions where hunt_type = p_type and kind = p_kind and status = 'live'), 0) end $$;

-- one event on a hunt: its payload carries the hunt's versions at this moment (nulls left out; p_own = false leaves them out: a reply carries the send's versions in p_extra) plus p_extra
create or replace function hunt_event(p_hunt uuid, p_event text, p_class text, p_at timestamptz, p_source text, p_ref text, p_extra jsonb default '{}', p_own boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare h record;
begin
  select id, workspace_id, build_version, video_version into h from hunt_items where id = p_hunt;
  if not found then return; end if;
  insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
  values (h.workspace_id, null, h.id, coalesce(p_at, now()),
          case when p_class = 'supplemental' then 'video' when p_event = 'replied' then 'replied' when p_event = 'interview' then 'interviewing' else 'reached' end,
          p_event, p_source, p_ref, p_event, p_class,
          case when p_own then jsonb_strip_nulls(jsonb_build_object('build_version', h.build_version, 'video_version', h.video_version)) else '{}'::jsonb end || coalesce(p_extra, '{}'))
  on conflict (workspace_id, source, ref) do nothing;
end $$;

-- stamp a hunt's version once (never rewritten): kind build or video
create or replace function hunt_stamp(p_hunt uuid, p_kind version_kind) returns void language plpgsql security definer set search_path = public as $$
declare t text; v int;
begin
  select hunt_type into t from hunt_items where id = p_hunt;
  v := type_stamp(t, p_kind);
  if v is null then return; end if;
  if p_kind = 'build' then update hunt_items set build_version = v where id = p_hunt and build_version is null;
  else update hunt_items set video_version = v where id = p_hunt and video_version is null; end if;
end $$;

-- a render: stamp the video version, write video.rendered (the old variant rides in the payload, nothing branches on it)
create or replace function hunt_event_render() returns trigger language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select j.hunt_id into hid from oneshot_jobs j join hunt_items h on h.id = j.hunt_id and h.deleted_at is null where j.slug = new.job_slug;
  if hid is null then return null; end if;
  perform hunt_stamp(hid, 'video');
  perform hunt_event(hid, 'video.rendered', 'supplemental', coalesce(new.rendered_at, now()), 'oneshot_versions', 'render:' || new.job_slug || '#' || new.n,
    jsonb_build_object('legacy_variant', jsonb_build_object('variant_id', new.variant_id, 'variant_version', new.variant_version, 'look', new.look, 'n', new.n)));
  return null;
exception when others then raise warning 'hunt_event_render: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_render on oneshot_versions;
create trigger hunt_event_render after insert on oneshot_versions for each row execute function hunt_event_render();

-- a build: the job is ready -> stamp the build version, write built
create or replace function hunt_event_built() returns trigger language plpgsql security definer set search_path = public as $$
declare at timestamptz;
begin
  if new.hunt_id is null then return null; end if;
  begin at := coalesce(new.ready_at, nullif(new.doc->'t'->>'ready', '')::timestamptz); exception when others then at := null; end;
  if at is null then return null; end if;
  if tg_op = 'UPDATE' then
    if old.ready_at is not null then return null; end if;
    begin if nullif(old.doc->'t'->>'ready', '') is not null then return null; end if; exception when others then null; end;
  end if;
  if not exists (select 1 from hunt_items where id = new.hunt_id and deleted_at is null and hunt_type in ('upwork', 'founder')) then return null; end if;
  perform hunt_stamp(new.hunt_id, 'build');
  perform hunt_event(new.hunt_id, 'built', 'core', at, 'oneshot_jobs', 'built:' || new.slug);
  return null;
exception when others then raise warning 'hunt_event_built: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_built on oneshot_jobs;
create trigger hunt_event_built after insert or update of ready_at, doc on oneshot_jobs for each row execute function hunt_event_built();

-- the video stages of a hunt: recorded, rendered, sent, watched. Stamps the video version at the first of them; the stage never reaches a status.
create or replace function hunt_event_vsl_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare ev text;
begin
  if new.vsl_stage is not distinct from old.vsl_stage then return null; end if;
  ev := case new.vsl_stage when 'recorded' then 'video.recorded' when 'rendered' then 'video.rendered' when 'sent' then 'video.sent' when 'watched' then 'video.opened' end;
  if ev is null then return null; end if;
  perform hunt_stamp(new.id, 'video');
  perform hunt_event(new.id, ev, 'supplemental', now(), 'hunt_items.vsl_stage', 'vsl_stage:' || new.id || ':' || new.vsl_stage);
  return null;
exception when others then raise warning 'hunt_event_vsl_stage: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_vsl_stage on hunt_items;
create trigger hunt_event_vsl_stage after update of vsl_stage on hunt_items for each row execute function hunt_event_vsl_stage();

-- an application that went out is the build of a founder or cold_apps hunt: stamp it, write applied
create or replace function hunt_event_applied() returns trigger language plpgsql security definer set search_path = public as $$
declare was boolean := false; now_ boolean; at timestamptz;
begin
  if new.hunt_type not in ('founder', 'cold_apps') then return null; end if;
  now_ := new.details->'application'->>'state' = 'submitted' or new.details->'application'->>'submitted' = 'true';
  if not coalesce(now_, false) then return null; end if;
  if tg_op = 'UPDATE' then was := coalesce(old.details->'application'->>'state' = 'submitted' or old.details->'application'->>'submitted' = 'true', false); end if;
  if was then return null; end if;
  begin at := nullif(new.details->'application'->>'submitted_at', '')::timestamptz; exception when others then at := null; end;
  perform hunt_stamp(new.id, 'build');
  perform hunt_event(new.id, 'applied', 'core', coalesce(at, now()), 'application', 'applied:' || new.id);
  return null;
exception when others then raise warning 'hunt_event_applied: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_applied on hunt_items;
create trigger hunt_event_applied after insert or update of details on hunt_items for each row execute function hunt_event_applied();

-- an outbound touch that went out: the core event sent (text, email, LinkedIn, proposal). Written from the touch alone: it never looks at a video.
create or replace function hunt_event_sent() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.item_id is null or new.status <> 'sent' then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'sent' then return null; end if;
  perform hunt_event(new.item_id, 'sent', 'core', new.sent_at, 'touches', 'touch:' || new.id, jsonb_build_object('channel', new.channel, 'step', new.step));
  return null;
exception when others then raise warning 'hunt_event_sent: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_sent on touches;
create trigger hunt_event_sent after insert or update of status on touches for each row execute function hunt_event_sent();

-- a reply: the core event replied, attributed to the versions of the send it answers (the latest sent event of the hunt), not to whatever the hunt has become
create or replace function hunt_event_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare vs jsonb;
begin
  if new.item_id is null or coalesce(new.outcome, '') in ('bounce', 'unsubscribe') then return null; end if;
  select jsonb_strip_nulls(jsonb_build_object('build_version', payload->'build_version', 'video_version', payload->'video_version')) into vs
    from deal_events where hunt_item_id = new.item_id and class = 'core' and event = 'sent' and at <= new.received_at order by at desc limit 1;
  perform hunt_event(new.item_id, 'replied', 'core', new.received_at, 'replies', 'reply:' || new.id, coalesce(vs, '{}') || jsonb_build_object('channel', new.channel, 'outcome', new.outcome), vs is null);
  return null;
exception when others then raise warning 'hunt_event_reply: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_reply on replies;
create trigger hunt_event_reply after insert on replies for each row execute function hunt_event_reply();

-- the Upwork proposal tracker: viewed, replied, interview, hired, paid are core; a video opened (vsl_viewed) is supplemental
create or replace function hunt_event_tracker() returns trigger language plpgsql security definer set search_path = public as $$
declare hid uuid; vs jsonb;
begin
  if new.kind not in ('viewed', 'replied', 'interview', 'hired', 'paid', 'vsl_viewed') then return null; end if;
  select t.item_id into hid from touches t where t.channel = 'upwork' and t.provider_id = new.proposal_id and t.item_id is not null limit 1;
  if hid is null then return null; end if;
  if new.kind = 'vsl_viewed' then
    perform hunt_stamp(hid, 'video');
    perform hunt_event(hid, 'video.opened', 'supplemental', new.at, 'proposal_tracker', 'tracker:' || new.id, jsonb_build_object('proposal_id', new.proposal_id));
  else
    select jsonb_strip_nulls(jsonb_build_object('build_version', payload->'build_version', 'video_version', payload->'video_version')) into vs
      from deal_events where hunt_item_id = hid and class = 'core' and event = 'sent' and at <= new.at order by at desc limit 1;
    perform hunt_event(hid, new.kind, 'core', new.at, 'proposal_tracker', 'tracker:' || new.id, coalesce(vs, '{}') || jsonb_build_object('proposal_id', new.proposal_id), vs is null);
  end if;
  return null;
exception when others then raise warning 'hunt_event_tracker: %', sqlerrm; return null;
end $$;
drop trigger if exists hunt_event_tracker on proposal_tracker_event;
create trigger hunt_event_tracker after insert on proposal_tracker_event for each row execute function hunt_event_tracker();

-- ---- backfill: the core events that already happened, so version_results (PR 5) has history. A send is attributed to the versions that existed when it went out:
-- the build version if the hunt has one (a build precedes its send), the video version only if a video event was already on the hunt at that time.
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, t.sent_at, 'reached', 'sent', 'touches', 'touch:' || t.id, 'sent', 'core',
       jsonb_strip_nulls(jsonb_build_object('build_version', h.build_version,
         'video_version', case when exists (select 1 from deal_events e where e.hunt_item_id = h.id and e.class = 'supplemental' and e.event in ('video.rendered', 'video.sent') and e.at <= t.sent_at) then 0 end))
         || jsonb_build_object('channel', t.channel, 'step', t.step)
  from touches t join hunt_items h on h.id = t.item_id
 where t.status = 'sent' and h.deleted_at is null
on conflict (workspace_id, source, ref) do nothing;
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, r.received_at, 'replied', 'replied', 'replies', 'reply:' || r.id, 'replied', 'core',
       coalesce((select jsonb_strip_nulls(jsonb_build_object('build_version', s.payload->'build_version', 'video_version', s.payload->'video_version'))
                   from deal_events s where s.hunt_item_id = h.id and s.class = 'core' and s.event = 'sent' and s.at <= r.received_at order by s.at desc limit 1), '{}')
         || jsonb_build_object('channel', r.channel, 'outcome', r.outcome)
  from replies r join hunt_items h on h.id = r.item_id
 where h.deleted_at is null and coalesce(r.outcome, '') not in ('bounce', 'unsubscribe')
on conflict (workspace_id, source, ref) do nothing;
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, p.at, case when p.kind = 'vsl_viewed' then 'video' when p.kind = 'replied' then 'replied' when p.kind = 'interview' then 'interviewing' else 'reached' end,
       case when p.kind = 'vsl_viewed' then 'video.opened' else p.kind end, 'proposal_tracker', 'tracker:' || p.id,
       case when p.kind = 'vsl_viewed' then 'video.opened' else p.kind end, case when p.kind = 'vsl_viewed' then 'supplemental' else 'core' end,
       coalesce((select jsonb_strip_nulls(jsonb_build_object('build_version', s.payload->'build_version', 'video_version', s.payload->'video_version'))
                   from deal_events s where s.hunt_item_id = h.id and s.class = 'core' and s.event = 'sent' and s.at <= p.at order by s.at desc limit 1), '{}')
         || jsonb_build_object('proposal_id', p.proposal_id)
  from proposal_tracker_event p
  join lateral (select t.item_id from touches t where t.channel = 'upwork' and t.provider_id = p.proposal_id and t.item_id is not null limit 1) tt on true
  join hunt_items h on h.id = tt.item_id
 where h.deleted_at is null and p.kind in ('viewed', 'replied', 'interview', 'hired', 'paid', 'vsl_viewed')
on conflict (workspace_id, source, ref) do nothing;
-- built (a ready job) and applied (a submitted application): the same two facts the build_version backfill read in 0050, as events
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, coalesce(j.ready_at, nullif(j.doc->'t'->>'ready', '')::timestamptz), 'reached', 'built', 'oneshot_jobs', 'built:' || j.slug, 'built', 'core',
       jsonb_strip_nulls(jsonb_build_object('build_version', h.build_version))
  from oneshot_jobs j join hunt_items h on h.id = j.hunt_id
 where h.deleted_at is null and h.hunt_type in ('upwork', 'founder') and coalesce(j.ready_at, nullif(j.doc->'t'->>'ready', '')::timestamptz) is not null
on conflict (workspace_id, source, ref) do nothing;
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, coalesce(nullif(h.details->'application'->>'submitted_at', '')::timestamptz, h.updated_at), 'reached', 'applied', 'application', 'applied:' || h.id, 'applied', 'core',
       jsonb_strip_nulls(jsonb_build_object('build_version', h.build_version))
  from hunt_items h
 where h.deleted_at is null and h.hunt_type in ('founder', 'cold_apps')
   and (h.details->'application'->>'state' = 'submitted' or h.details->'application'->>'submitted' = 'true')
on conflict (workspace_id, source, ref) do nothing;
