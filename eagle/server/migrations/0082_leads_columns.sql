-- Leads review step 13a (Part of #8893, #14135): the rest of the DB flip after Rename S1 (0078 made leads/lead_sources the real tables).
-- Renames the 19 remaining hunt_* columns (lead_id, lead_source, lead_icon, lead_label, lead_rows*), hunt_summary -> lead_summary, 19 indexes, constraints,
-- triggers and 13 functions, and rewrites every function body to the new names. The old names stay as compat views for the migrate window:
-- hunt_items/hunt_types (S1) and hunt_summary here; the contract migration drops them once pg_stat_statements shows no caller.
-- Idempotent guard: does nothing once oneshot_jobs.lead_id exists.
DO $mig$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'oneshot_jobs' AND column_name = 'lead_id') THEN RETURN; END IF;
  SET LOCAL lock_timeout = '10s';
  DROP VIEW IF EXISTS lead_summary;
  ALTER VIEW hunt_summary RENAME TO lead_summary;
  ALTER VIEW lead_summary RENAME COLUMN hunt_type TO lead_source;
  ALTER TABLE deal_events RENAME COLUMN hunt_item_id TO lead_id;
  ALTER TABLE deal_events_pending_twenty RENAME COLUMN hunt_item_id TO lead_id;
  ALTER TABLE deals_pending_twenty RENAME COLUMN hunt_item_id TO lead_id;
  ALTER TABLE job_applications RENAME COLUMN hunt_item_id TO lead_id;
  ALTER TABLE one_shot_systems RENAME COLUMN hunt_type TO lead_source;
  ALTER TABLE oneshot_jobs RENAME COLUMN hunt_id TO lead_id;
  ALTER TABLE type_versions RENAME COLUMN hunt_type TO lead_source;
  ALTER VIEW account_timeline RENAME COLUMN hunt_type TO lead_source;
  ALTER VIEW company_coverage RENAME COLUMN hunt_items TO lead_rows;
  ALTER VIEW company_coverage RENAME COLUMN hunt_items_linked TO lead_rows_linked;
  ALTER VIEW company_coverage RENAME COLUMN hunt_items_no_company_identity TO lead_rows_no_company_identity;
  ALTER VIEW deal_rows RENAME COLUMN hunt_item_id TO lead_id;
  ALTER VIEW feed_rows RENAME COLUMN hunt_icon TO lead_icon;
  ALTER VIEW feed_rows RENAME COLUMN hunt_label TO lead_label;
  ALTER VIEW feed_rows RENAME COLUMN hunt_type TO lead_source;
  ALTER VIEW oneshot_review_view RENAME COLUMN hunt_id TO lead_id;
  ALTER VIEW version_results RENAME COLUMN hunt_type TO lead_source;

  ALTER INDEX IF EXISTS hunt_items_job_id_uq RENAME TO leads_job_id_uq;
  ALTER INDEX IF EXISTS deal_events_hunt_idx RENAME TO deal_events_lead_idx;
  ALTER INDEX IF EXISTS hunt_items_company_idx RENAME TO leads_company_idx;
  ALTER INDEX IF EXISTS oneshot_jobs_hunt RENAME TO oneshot_jobs_lead;
  ALTER INDEX IF EXISTS hunt_items_feed_idx RENAME TO leads_feed_idx;
  ALTER INDEX IF EXISTS hunt_items_account_idx RENAME TO leads_account_idx;
  ALTER INDEX IF EXISTS hunt_items_details_gin RENAME TO leads_details_gin;
  ALTER INDEX IF EXISTS hunt_items_rejected_idx RENAME TO leads_rejected_idx;
  ALTER INDEX IF EXISTS hunt_items_dropped_intake_idx RENAME TO leads_dropped_intake_idx;
  ALTER INDEX IF EXISTS hunt_items_one_per_company RENAME TO leads_one_per_company;
  ALTER INDEX IF EXISTS hunt_items_lane_idx RENAME TO leads_lane_idx;
  ALTER INDEX IF EXISTS hunt_items_source_idx RENAME TO leads_source_idx;
  ALTER INDEX IF EXISTS hunt_items_job_id_idx RENAME TO leads_job_id_idx;
  ALTER INDEX IF EXISTS hunt_items_sends_idx RENAME TO leads_sends_idx;
  ALTER INDEX IF EXISTS hunt_items_stop_reason_idx RENAME TO leads_stop_reason_idx;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_id_not_null TO lead_sources_id_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_workspace_id_not_null TO lead_sources_workspace_id_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_key_not_null TO lead_sources_key_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_label_not_null TO lead_sources_label_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_icon_not_null TO lead_sources_icon_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_version_not_null TO lead_sources_version_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_fields_schema_not_null TO lead_sources_fields_schema_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_roost_rules_not_null TO lead_sources_roost_rules_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_created_at_not_null TO lead_sources_created_at_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_updated_at_not_null TO lead_sources_updated_at_not_null;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_pkey TO lead_sources_pkey;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_workspace_id_key_key TO lead_sources_workspace_id_key_key;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_workspace_id_fkey TO lead_sources_workspace_id_fkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_fit_check TO leads_fit_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_vsl_stage_check TO leads_vsl_stage_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_reply_status_check TO leads_reply_status_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_id_not_null TO leads_id_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_workspace_id_not_null TO leads_workspace_id_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_hunt_type_id_not_null TO leads_lead_source_id_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_hunt_type_not_null TO leads_lead_source_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_external_id_not_null TO leads_external_id_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_target_not_null TO leads_target_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_signal_not_null TO leads_signal_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_signal_at_not_null TO leads_signal_at_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_found_at_not_null TO leads_found_at_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_stage_not_null TO leads_stage_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_vsl_stage_not_null TO leads_vsl_stage_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_reply_status_not_null TO leads_reply_status_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_details_not_null TO leads_details_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_created_by_not_null TO leads_created_by_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_created_at_not_null TO leads_created_at_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_updated_at_not_null TO leads_updated_at_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_pkey TO leads_pkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_workspace_id_hunt_type_external_id_key TO leads_workspace_id_lead_source_external_id_key;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_workspace_id_fkey TO leads_workspace_id_fkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_hunt_type_id_fkey TO leads_lead_source_id_fkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_person_id_fkey TO leads_person_id_fkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_company_id_fkey TO leads_company_id_fkey;
  ALTER TABLE one_shot_systems RENAME CONSTRAINT one_shot_systems_hunt_type_not_null TO one_shot_systems_lead_source_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_one_shot_system_fk TO leads_one_shot_system_fk;
  ALTER TABLE job_applications RENAME CONSTRAINT deals_hunt_item_id_fkey TO deals_lead_id_fkey;
  ALTER TABLE oneshot_jobs RENAME CONSTRAINT oneshot_jobs_hunt_id_fkey TO oneshot_jobs_lead_id_fkey;
  ALTER TABLE deal_events RENAME CONSTRAINT deal_events_hunt_item_id_fkey TO deal_events_lead_id_fkey;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_source_not_null TO leads_source_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_source_check TO leads_source_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_stop_reason_check TO leads_stop_reason_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_sends_not_null TO leads_sends_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_kit_refs_not_null TO leads_kit_refs_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_lane_not_null TO leads_lane_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_lane_check TO leads_lane_check;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_ladder_not_null TO lead_sources_ladder_not_null;
  ALTER TABLE type_versions RENAME CONSTRAINT type_versions_hunt_type_not_null TO type_versions_lead_source_not_null;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_versions_check TO leads_versions_check;
  ALTER TABLE lead_sources RENAME CONSTRAINT hunt_types_video_kind_check TO lead_sources_video_kind_check;
  ALTER TABLE type_versions RENAME CONSTRAINT type_versions_hunt_type_check TO type_versions_lead_source_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_stage_check TO leads_stage_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_check TO leads_check;
  ALTER TABLE leads RENAME CONSTRAINT hunt_items_account_id_fkey TO leads_account_id_fkey;
  ALTER TRIGGER hunt_items_one_shot_system ON leads RENAME TO leads_one_shot_system;
  ALTER TRIGGER hunt_types_updated ON lead_sources RENAME TO lead_sources_updated;
  ALTER TRIGGER hunt_items_versions_guard ON leads RENAME TO leads_versions_guard;
  ALTER TRIGGER hunt_items_updated ON leads RENAME TO leads_updated;
  ALTER TRIGGER hunt_event_render ON oneshot_versions RENAME TO lead_event_render;
  ALTER TRIGGER hunt_event_built ON oneshot_jobs RENAME TO lead_event_built;
  ALTER TRIGGER hunt_event_vsl_stage ON leads RENAME TO lead_event_vsl_stage;
  ALTER TRIGGER hunt_event_applied ON leads RENAME TO lead_event_applied;
  ALTER TRIGGER hunt_event_sent ON touches RENAME TO lead_event_sent;
  ALTER TRIGGER hunt_event_reply ON replies RENAME TO lead_event_reply;
  ALTER TRIGGER hunt_event_tracker ON proposal_tracker_event RENAME TO lead_event_tracker;
  ALTER TRIGGER hunt_items_company_first_trg ON leads RENAME TO leads_company_first_trg;
  DROP FUNCTION IF EXISTS default_one_shot_system(uuid, text);
  ALTER FUNCTION hunt_event_applied() RENAME TO lead_event_applied;
  ALTER FUNCTION hunt_event_built() RENAME TO lead_event_built;
  ALTER FUNCTION hunt_event_render() RENAME TO lead_event_render;
  ALTER FUNCTION hunt_event_reply() RENAME TO lead_event_reply;
  ALTER FUNCTION hunt_event_sent() RENAME TO lead_event_sent;
  ALTER FUNCTION hunt_event_tracker() RENAME TO lead_event_tracker;
  ALTER FUNCTION hunt_event_vsl_stage() RENAME TO lead_event_vsl_stage;
  ALTER FUNCTION hunt_items_company_first() RENAME TO leads_company_first;
  ALTER FUNCTION hunt_items_one_shot_system() RENAME TO leads_one_shot_system;
  ALTER FUNCTION hunt_items_versions_guard() RENAME TO leads_versions_guard;
  ALTER FUNCTION oneshot_link_hunt(text) RENAME TO oneshot_link_lead;
END $mig$;
CREATE OR REPLACE FUNCTION public.ab_arm(p_ws uuid, p_experiment text, p_item uuid, p_per_arm integer DEFAULT 245)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a text; arms_open text[];
begin
  perform pg_advisory_xact_lock(hashtextextended(p_ws::text || ':ab:' || p_experiment, 0));
  select arm into a from ab_assignments where workspace_id = p_ws and experiment = p_experiment and item_id = p_item;
  if a is not null then return a; end if;
  if exists (select 1 from touches t where t.item_id = p_item and t.status = 'sent') then return null; end if;  -- first touch already went: not a fresh unit
  select x.arm into a from ab_assignments x join leads j on j.id = x.item_id, leads i
   where i.id = p_item and x.workspace_id = p_ws and x.experiment = p_experiment
     and i.company_id is not null and j.company_id = i.company_id and company_is_real(i.company_id) limit 1;
  if a is null then
    select array_agg(arm) into arms_open from (values ('demo'), ('plain')) v(arm)
     where (select count(*) from ab_assignments x where x.workspace_id = p_ws and x.experiment = p_experiment and x.arm = v.arm) < p_per_arm;
    if arms_open is null then return null; end if;
    a := arms_open[1 + floor(random() * array_length(arms_open, 1))::int];
  end if;
  insert into ab_assignments (workspace_id, experiment, item_id, arm, per_arm) values (p_ws, p_experiment, p_item, a, p_per_arm);
  return a;
end $function$;
CREATE OR REPLACE FUNCTION public.account_item(p_item uuid, p_kind text, p_actor jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
AS $function$
declare v_item leads; v_account uuid;
begin
  select * into v_item from leads where id = p_item for update;
  if v_item.id is null then raise exception 'lead % not found', p_item; end if;
  select id into v_account from accounts
    where workspace_id = v_item.workspace_id and person_id = v_item.person_id and deleted_at is null;
  if v_account is null then
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id)
    values (v_item.workspace_id, v_item.person_id, v_item.company_id, p_kind, v_item.id)
    returning id into v_account;
  end if;
  update leads set stage = 'converted', account_id = v_account where id = p_item;
  insert into events (workspace_id, item_id, account_id, type, actor, data)
  values (v_item.workspace_id, p_item, v_account, 'item.converted', p_actor,
          jsonb_build_object('kind', p_kind, 'lead_source', v_item.lead_source, 'target', v_item.target));
  return v_account;
end $function$;
CREATE OR REPLACE FUNCTION public.cancel_queued_on_reply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce(new.outcome, '') = 'bounce' then return null; end if;
  update touches t set status = 'cancelled',
         details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('reason', 'reply received (' || coalesce(new.outcome, 'unclassified') || ')', 'reply', new.id)
   where t.workspace_id = new.workspace_id and t.status in ('queued', 'drafted')
     and (t.item_id in (select lead_item_ids(new.workspace_id, new.item_id, new.account_id))
          or t.account_id = new.account_id
          or t.item_id in (select i.id from leads i, accounts r
                            where r.id = new.account_id and i.workspace_id = new.workspace_id and i.deleted_at is null
                              and r.company_id is not null and i.company_id = r.company_id and company_is_real(r.company_id)));
  return null;
end $function$;
CREATE OR REPLACE FUNCTION public.connect_account(p_account uuid, p_via text, p_at timestamp with time zone, p_actor jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v accounts; it record;
begin
  select * into v from accounts where id = p_account and deleted_at is null for update;
  if v.id is null then return null; end if;
  if v.connected_at is null then
    update accounts set connected_at = coalesce(p_at, now()), connected_via = p_via, updated_at = now() where id = p_account;
    insert into events (workspace_id, account_id, type, actor, data)
    values (v.workspace_id, p_account, 'account.connected', p_actor, jsonb_build_object('via', p_via, 'at', coalesce(p_at, now()), 'rule', 'connected'));
  end if;
  for it in select id, lead_source, target from leads
      where workspace_id = v.workspace_id and deleted_at is null and stage not in ('converted', 'passed')
        and ((v.person_id is not null and person_id = v.person_id) or id in (select item_id from replies where account_id = p_account and item_id is not null))
  loop
    update leads set stage = 'converted', account_id = p_account where id = it.id;
    insert into events (workspace_id, item_id, account_id, type, actor, data)
    values (v.workspace_id, it.id, p_account, 'item.converted', p_actor,
            jsonb_build_object('kind', v.kind, 'lead_source', it.lead_source, 'target', it.target, 'rule', 'connected', 'via', p_via));
  end loop;
  return p_account;
end $function$;
CREATE OR REPLACE FUNCTION public.connect_item(p_item uuid, p_via text, p_at timestamp with time zone, p_actor jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v leads; v_account uuid; v_person uuid;
begin
  select * into v from leads where id = p_item for update;
  if v.id is null or v.deleted_at is not null or v.stage = 'passed' then return null; end if;
  v_account := v.account_id;
  if v_account is null then
    select r.account_id into v_account from replies r join accounts x on x.id = r.account_id and x.deleted_at is null
      where r.item_id = p_item and r.account_id is not null order by r.received_at limit 1;
  end if;
  if v_account is null and v.person_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and person_id = v.person_id and deleted_at is null limit 1;
  end if;
  if v_account is null and v.person_id is null and v.company_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and company_id = v.company_id and person_id is null and deleted_at is null limit 1;
  end if;
  if v_account is null then
    v_person := v.person_id;
    if v_person is null and v.company_id is null then   -- an anonymous Upwork client: the person is the lead's own name until Twenty knows him
      insert into people (workspace_id, full_name) values (v.workspace_id, v.target) returning id into v_person;
      update leads set person_id = v_person where id = p_item;
    end if;
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id, origin, stage)
    values (v.workspace_id, v_person, v.company_id, 'prospect', p_item, v.lead_source, 'prospect: connected (' || p_via || ')')
    returning id into v_account;
  end if;
  if v.stage <> 'converted' then
    update leads set stage = 'converted', account_id = v_account where id = p_item;
    insert into events (workspace_id, item_id, account_id, type, actor, data)
    values (v.workspace_id, p_item, v_account, 'item.converted', p_actor,
            jsonb_build_object('lead_source', v.lead_source, 'target', v.target, 'rule', 'connected', 'via', p_via));
  end if;
  perform connect_account(v_account, p_via, p_at, p_actor);
  return v_account;
end $function$;
CREATE OR REPLACE FUNCTION public.default_one_shot_system(p_ws uuid, p_lead_source text)
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  select key from one_shot_systems where workspace_id = p_ws and lead_source = p_lead_source and is_default and deleted_at is null limit 1
$function$;
CREATE OR REPLACE FUNCTION public.lead_event(p_lead uuid, p_event text, p_class text, p_at timestamp with time zone, p_source text, p_ref text, p_extra jsonb DEFAULT '{}'::jsonb, p_own boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare h record;
begin
  select id, workspace_id, build_version, video_version into h from leads where id = p_lead;
  if not found then return; end if;
  insert into deal_events (workspace_id, deal_id, lead_id, at, stage, kind, source, ref, event, class, payload)
  values (h.workspace_id, null, h.id, coalesce(p_at, now()),
          case when p_class = 'supplemental' then 'video' when p_event = 'replied' then 'replied' when p_event = 'interview' then 'interviewing' else 'reached' end,
          p_event, p_source, p_ref, p_event, p_class,
          case when p_own then jsonb_strip_nulls(jsonb_build_object('build_version', h.build_version, 'video_version', h.video_version)) else '{}'::jsonb end || coalesce(p_extra, '{}'))
  on conflict (workspace_id, source, ref) do nothing;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_applied()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare was boolean := false; now_ boolean; at timestamptz;
begin
  if new.lead_source not in ('founder', 'cold_apps') then return null; end if;
  now_ := new.details->'application'->>'state' = 'submitted' or new.details->'application'->>'submitted' = 'true';
  if not coalesce(now_, false) then return null; end if;
  if tg_op = 'UPDATE' then was := coalesce(old.details->'application'->>'state' = 'submitted' or old.details->'application'->>'submitted' = 'true', false); end if;
  if was then return null; end if;
  begin at := nullif(new.details->'application'->>'submitted_at', '')::timestamptz; exception when others then at := null; end;
  perform lead_stamp(new.id, 'build');
  perform lead_event(new.id, 'applied', 'core', coalesce(at, now()), 'application', 'applied:' || new.id);
  return null;
exception when others then raise warning 'lead_event_applied: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_built()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare at timestamptz;
begin
  if new.lead_id is null then return null; end if;
  begin at := coalesce(new.ready_at, nullif(new.doc->'t'->>'ready', '')::timestamptz); exception when others then at := null; end;
  if at is null then return null; end if;
  if tg_op = 'UPDATE' then
    if old.ready_at is not null then return null; end if;
    begin if nullif(old.doc->'t'->>'ready', '') is not null then return null; end if; exception when others then null; end;
  end if;
  if not exists (select 1 from leads where id = new.lead_id and deleted_at is null and lead_source in ('upwork', 'founder')) then return null; end if;
  perform lead_stamp(new.lead_id, 'build');
  perform lead_event(new.lead_id, 'built', 'core', at, 'oneshot_jobs', 'built:' || new.slug);
  return null;
exception when others then raise warning 'lead_event_built: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_render()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare hid uuid;
begin
  select j.lead_id into hid from oneshot_jobs j join leads h on h.id = j.lead_id and h.deleted_at is null where j.slug = new.job_slug;
  if hid is null then return null; end if;
  perform lead_stamp(hid, 'video');
  perform lead_event(hid, 'video.rendered', 'supplemental', coalesce(new.rendered_at, now()), 'oneshot_versions', 'render:' || new.job_slug || '#' || new.n,
    jsonb_build_object('legacy_variant', jsonb_build_object('variant_id', new.variant_id, 'variant_version', new.variant_version, 'look', new.look, 'n', new.n)));
  return null;
exception when others then raise warning 'lead_event_render: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_reply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare vs jsonb;
begin
  if new.item_id is null or coalesce(new.outcome, '') in ('bounce', 'unsubscribe') then return null; end if;
  select jsonb_strip_nulls(jsonb_build_object('build_version', payload->'build_version', 'video_version', payload->'video_version')) into vs
    from deal_events where lead_id = new.item_id and class = 'core' and event = 'sent' and at <= new.received_at order by at desc limit 1;
  perform lead_event(new.item_id, 'replied', 'core', new.received_at, 'replies', 'reply:' || new.id, coalesce(vs, '{}') || jsonb_build_object('channel', new.channel, 'outcome', new.outcome), vs is null);
  return null;
exception when others then raise warning 'lead_event_reply: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_sent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.item_id is null or new.status <> 'sent' then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'sent' then return null; end if;
  perform lead_event(new.item_id, 'sent', 'core', new.sent_at, 'touches', 'touch:' || new.id, jsonb_build_object('channel', new.channel, 'step', new.step));
  return null;
exception when others then raise warning 'lead_event_sent: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_tracker()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare hid uuid; vs jsonb;
begin
  if new.kind not in ('viewed', 'replied', 'interview', 'hired', 'paid', 'vsl_viewed') then return null; end if;
  select t.item_id into hid from touches t where t.channel = 'upwork' and t.provider_id = new.proposal_id and t.item_id is not null limit 1;
  if hid is null then return null; end if;
  if new.kind = 'vsl_viewed' then
    perform lead_stamp(hid, 'video');
    perform lead_event(hid, 'video.opened', 'supplemental', new.at, 'proposal_tracker', 'tracker:' || new.id, jsonb_build_object('proposal_id', new.proposal_id));
  else
    select jsonb_strip_nulls(jsonb_build_object('build_version', payload->'build_version', 'video_version', payload->'video_version')) into vs
      from deal_events where lead_id = hid and class = 'core' and event = 'sent' and at <= new.at order by at desc limit 1;
    perform lead_event(hid, new.kind, 'core', new.at, 'proposal_tracker', 'tracker:' || new.id, coalesce(vs, '{}') || jsonb_build_object('proposal_id', new.proposal_id), vs is null);
  end if;
  return null;
exception when others then raise warning 'lead_event_tracker: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_event_vsl_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ev text;
begin
  if new.vsl_stage is not distinct from old.vsl_stage then return null; end if;
  ev := case new.vsl_stage when 'recorded' then 'video.recorded' when 'rendered' then 'video.rendered' when 'sent' then 'video.sent' when 'watched' then 'video.opened' end;
  if ev is null then return null; end if;
  perform lead_stamp(new.id, 'video');
  perform lead_event(new.id, ev, 'supplemental', now(), 'leads.vsl_stage', 'vsl_stage:' || new.id || ':' || new.vsl_stage);
  return null;
exception when others then raise warning 'lead_event_vsl_stage: %', sqlerrm; return null;
end $function$;
CREATE OR REPLACE FUNCTION public.leads_company_first()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.company_id IS NULL AND new.lead_source <> 'upwork' THEN
    NEW.company_id := resolve_company(NEW.workspace_id, NEW.target, NULLIF(NEW.details->>'domain', ''),
                        coalesce(NEW.details->>'link', NEW.details->>'url'), 'apply_url');
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.leads_one_shot_system()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.one_shot_system is null and ((tg_op = 'INSERT' and new.lead_source = 'upwork')
      or new.stage = 'one_shot' or new.vsl_stage <> 'none' or new.details->'oneshot'->>'status' = 'ready') then
    new.one_shot_system := default_one_shot_system(new.workspace_id, new.lead_source);
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.leads_versions_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.build_version is not null and not exists (select 1 from type_versions v where v.lead_source = new.lead_source and v.kind = 'build' and v.version = new.build_version) then
    raise exception 'lead % has build_version % but type % has no such build version', new.id, new.build_version, new.lead_source;
  end if;
  if new.video_version is not null and not exists (select 1 from type_versions v where v.lead_source = new.lead_source and v.kind = 'video' and v.version = new.video_version) then
    raise exception 'lead % has video_version % but type % has no such video version', new.id, new.video_version, new.lead_source;
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_stamp(p_lead uuid, p_kind version_kind)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text; v int;
begin
  select lead_source into t from leads where id = p_lead;
  v := type_stamp(t, p_kind);
  if v is null then return; end if;
  if p_kind = 'build' then update leads set build_version = v where id = p_lead and build_version is null;
  else update leads set video_version = v where id = p_lead and video_version is null; end if;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_item_ids(p_ws uuid, p_item uuid, p_account uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with seed as (
    select i.person_id, i.company_id, i.account_id from leads i where i.id = p_item and i.workspace_id = p_ws
    union all
    select r.person_id, r.company_id, r.id from accounts r where r.id = p_account and r.workspace_id = p_ws
  ), person_company as (   -- a person's own company counts too (the reply came from someone who works there)
    select p.company_id from people p, seed s where p.id = s.person_id and p.company_id is not null
  )
  select distinct i.id from leads i, seed s
   where i.workspace_id = p_ws and i.deleted_at is null
     and (i.id = p_item
          or (s.account_id is not null and i.account_id = s.account_id)
          or (s.person_id is not null and i.person_id = s.person_id)
          or (s.company_id is not null and i.company_id = s.company_id and company_is_real(s.company_id))
          or (i.company_id in (select company_id from person_company) and company_is_real(i.company_id)))
$function$;
CREATE OR REPLACE FUNCTION public.lead_merge(ws uuid, p jsonb)
 RETURNS SETOF leads
 LANGUAGE plpgsql
AS $function$
declare k leads; ht text := p->>'leadSource'; ext text := p->>'externalId'; own uuid; roles jsonb; d jsonb; ent jsonb; app jsonb; ok boolean;
begin
  perform set_config('app.lead_merge', '', true);
  if ht is null or ht not in ('founder', 'cold_apps') or company_name_key(p->>'target') is null then return; end if;
  select * into k from leads where workspace_id = ws and deleted_at is null and lead_source in ('founder', 'cold_apps')
     and company_name_key(target) = company_name_key(p->>'target') limit 1 for update;
  if not found then return; end if;
  select id into own from leads where workspace_id = ws and lead_source = ht and external_id = ext;
  if own = k.id then return; end if;
  d := coalesce(k.details, '{}'::jsonb);
  roles := case when jsonb_typeof(d->'roles') = 'array' and jsonb_array_length(d->'roles') > 0 then d->'roles'
    else jsonb_build_array(jsonb_build_object('role', k.signal, 'external_id', k.external_id, 'link', coalesce(k.details->>'link', k.external_id), 'lead_source', k.lead_source,
           'job_id', k.job_id, 'stage', k.stage, 'application_state', k.details->'application'->>'state', 'lead_id', k.id, 'signal_at', k.signal_at)) end;
  app := p->'details'->'application';
  ent := jsonb_strip_nulls(jsonb_build_object('role', p->>'signal', 'external_id', ext, 'link', coalesce(p->'details'->>'link', p->'details'->>'url', ext), 'lead_source', ht,
           'job_id', p->>'jobId', 'application_state', app->>'state', 'signal_at', p->>'signalAt'));
  if exists (select 1 from jsonb_array_elements(roles) r where r->>'external_id' = ext) then
    select jsonb_agg(case when r->>'external_id' = ext then r || ent else r end order by o) into roles from jsonb_array_elements(roles) with ordinality t(r, o);
  else
    roles := roles || (ent || jsonb_build_object('stage', coalesce(p->>'stage', 'new')));
  end if;
  d := d || jsonb_build_object('roles', roles);
  if jsonb_typeof(app) = 'object' and (not (d ? 'application')
     or ((app->>'submitted' = 'true' or app->>'state' = 'submitted') and not (coalesce(d->'application'->>'submitted' = 'true', false) or coalesce(d->'application'->>'state' = 'submitted', false)))) then
    d := d || jsonb_build_object('application', app);
  end if;
  if d is distinct from k.details then
    update leads set details = d where id = k.id returning * into k;
    perform set_config('app.lead_merge', 'updated', true);
  else
    perform set_config('app.lead_merge', 'unchanged', true);
  end if;
  return next k;
end $function$;
CREATE OR REPLACE FUNCTION public.lead_replies(p_ws uuid, p_item uuid)
 RETURNS SETOF replies
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with i as materialized (select * from leads where id = p_item and workspace_id = p_ws),
       ids as materialized (select lead_item_ids(p_ws, p_item, (select account_id from i)) as id),   -- once, not once per reply row
       accts as materialized (select rr.id from accounts rr, i where rr.workspace_id = p_ws
                              and (rr.id = i.account_id
                                   or (rr.person_id is not null and rr.person_id = i.person_id)
                                   or (rr.company_id = i.company_id and company_is_real(i.company_id))
                                   or (rr.person_id in (select pp.id from people pp where pp.company_id = i.company_id) and company_is_real(i.company_id))))
  select p.* from replies p, i
   where p.workspace_id = p_ws and p.outcome is distinct from 'bounce'
     and (p.item_id in (select id from ids) or p.account_id in (select id from accts))
$function$;
CREATE OR REPLACE FUNCTION public.one_shots_set_system()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  update leads i set one_shot_system = default_one_shot_system(i.workspace_id, i.lead_source)
   where i.id = new.item_id and i.one_shot_system is null;
  return null;
end $function$;
CREATE OR REPLACE FUNCTION public.oneshot_emit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare slug text; j oneshot_jobs; extra jsonb := '{}';
begin
  if tg_table_name = 'oneshot_jobs' then
    slug := new.slug;
    if tg_op = 'UPDATE' and old.ready_at is not distinct from new.ready_at and old.stopped_at is not distinct from new.stopped_at
       and old.variant_id is not distinct from new.variant_id and old.lead_id is not distinct from new.lead_id then
      return null;                                      -- a save that changed only the record body is no event
    end if;
    j := new;
  else
    slug := new.job_slug;
    select * into j from oneshot_jobs where oneshot_jobs.slug = new.job_slug;
    if tg_table_name = 'oneshot_stages' then
      if tg_op = 'UPDATE' and old.status is not distinct from new.status and old.ended_at is not distinct from new.ended_at then return null; end if;
      extra := jsonb_build_object('stage', new.stage, 'attempt', new.attempt, 'status', new.status);
    elsif tg_table_name = 'oneshot_versions' then
      extra := jsonb_build_object('n', new.n, 'variant_id', new.variant_id);
    end if;
  end if;
  insert into events (workspace_id, item_id, type, actor, data)
  values (j.workspace_id, j.lead_id, 'oneshot.' || replace(tg_table_name, 'oneshot_', '') || '.' || lower(tg_op),
          '{"source":"oneshot-store"}', jsonb_build_object('slug', slug) || extra);
  return null;
end $function$;
CREATE OR REPLACE FUNCTION public.oneshot_link_lead(p_slug text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update oneshot_jobs j set lead_id = (select h.id from leads h where h.workspace_id = j.workspace_id and h.external_id = j.job_key and h.deleted_at is null
                                        order by h.lead_source = 'upwork' desc limit 1)
  where j.slug = p_slug and j.lead_id is null and j.job_key is not null
$function$;
CREATE OR REPLACE FUNCTION public.oneshot_prepare_sequence(p_item uuid, p_start timestamp with time zone, p_seq jsonb, p_touches jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t jsonb; ws uuid; n integer := 0; ex touches%rowtype;
begin
  select h.workspace_id into ws from leads h
    where h.id = p_item and h.deleted_at is null
      and exists (select 1 from oneshot_jobs j where j.lead_id = h.id and j.kind = 'founder');
  if ws is null then
    raise exception 'oneshot_prepare_sequence: % is not a founder lead', p_item;
  end if;
  if jsonb_typeof(p_seq) <> 'array' or jsonb_typeof(p_touches) <> 'array' then
    raise exception 'oneshot_prepare_sequence: sequence and touches must be arrays';
  end if;
  update leads set
    details = jsonb_set(jsonb_set(coalesce(details, '{}'::jsonb), '{sequence}', p_seq), '{sequence_start}', coalesce(details->'sequence_start', to_jsonb(p_start))),
    updated_at = now()
  where id = p_item and (details->'sequence' is distinct from p_seq or details->'sequence_start' is null);
  for t in select * from jsonb_array_elements(p_touches) loop
    if t->>'step' not in ('e1','li_connect','e2','li_engage','e3','li_dm') or t->>'channel' not in ('email','linkedin')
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
end $function$;
CREATE OR REPLACE FUNCTION public.proposal_tracker_sync(p_touch uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into proposal_tracker (proposal_id, workspace_id, item_id, touch_id, job_key, job_url, title, posted_at, sent_at, minutes_post_to_send,
                                connects, bid_usd, arm, sent_via, vsl_attached, vsl_file, one_shot, letter_file, proposals_band, client_spend_usd,
                                ledger_ts, source)
  select t.provider_id, t.workspace_id, t.item_id, t.id, i.external_id, coalesce(u.job_url, i.details->>'link'), coalesce(u.title, i.target),
         u.posted_at, t.sent_at,
         case when u.posted_at is null then null else round((extract(epoch from (t.sent_at - u.posted_at)) / 60)::numeric, 1) end,
         nullif(t.details->>'connects','')::int, nullif(t.details->>'bid_usd','')::numeric, t.details->>'arm', t.details->>'via',
         coalesce(t.details->>'arm' in ('E','F'), false) or exists (select 1 from events e where e.item_id = t.item_id and e.type = 'fact.applied' and e.data->>'kind' = 'video_attached'),
         (select e.data->'proof'->>'file' from events e where e.item_id = t.item_id and e.type = 'fact.applied' and e.data->>'kind' = 'video_attached' order by e.data->>'at' limit 1),
         coalesce(nullif(i.details->>'demo',''), (select o.kind from one_shots o where o.item_id = t.item_id and o.deleted_at is null order by o.created_at limit 1)),
         t.details->>'letter_file', u.proposals_band, u.client_spend_usd, t.details->>'ledger_ts',
         jsonb_build_object('send', 'touches+facts', 'posted_at', case when u.posted_at is null then null else 'upwork_jobs' end)
  from touches t
  join leads i on i.id = t.item_id
  left join upwork_jobs u on u.item_id = i.id
  where t.id = p_touch and t.channel = 'upwork' and t.status = 'sent' and t.provider_id ~ '^[0-9]{15,}$'
    and coalesce(t.details->>'via','') <> 'test_facts_live'
  on conflict (proposal_id) do update set
    vsl_attached = proposal_tracker.vsl_attached or excluded.vsl_attached,
    vsl_file = coalesce(proposal_tracker.vsl_file, excluded.vsl_file),
    one_shot = coalesce(proposal_tracker.one_shot, excluded.one_shot),
    letter_file = coalesce(proposal_tracker.letter_file, excluded.letter_file),
    posted_at = coalesce(proposal_tracker.posted_at, excluded.posted_at),
    minutes_post_to_send = coalesce(proposal_tracker.minutes_post_to_send, excluded.minutes_post_to_send),
    proposals_band = coalesce(proposal_tracker.proposals_band, excluded.proposals_band),
    client_spend_usd = coalesce(proposal_tracker.client_spend_usd, excluded.client_spend_usd),
    updated_at = now();
exception when others then
  raise warning 'proposal_tracker_sync(%): %', p_touch, sqlerrm;
end $function$;
CREATE OR REPLACE FUNCTION public.replies_link_touch()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare t touches%rowtype;
begin
  if new.touch_id is null then
    new.touch_id := reply_touch_for(new.workspace_id, new.thread_id, new.provider_id, new.account_id, new.item_id, new.channel, new.received_at);
  end if;
  if new.touch_id is not null and (new.item_id is null or new.account_id is null) then
    select * into t from touches where id = new.touch_id;
    new.item_id := coalesce(new.item_id, t.item_id);
    new.account_id := coalesce(new.account_id, t.account_id);
  end if;
  if new.item_id is not null and coalesce(new.outcome, '') not in ('bounce', 'unsubscribe') then
    update leads set reply_status = 'replied' where id = new.item_id and reply_status in ('none', 'opened', 'watched');
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.reply_sender_ok(p_item uuid, p_account uuid, p_sender text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a text := norm_addr(p_sender); ids uuid[];
begin
  if position('@' in a) = 0 then return true; end if;
  if is_own_address(a) then return false; end if;
  select array_agg(distinct x) into ids from (
    select i.person_id x from leads i where i.id = p_item
    union select ac.person_id from accounts ac where ac.id = p_account
    union select ac.person_id from leads i join accounts ac on ac.id = i.account_id where i.id = p_item) q
   where x is not null and exists (select 1 from people p where p.id = x);
  if ids is null then return true; end if;
  return exists (select 1 from people p where p.id = any(ids)
                  and (norm_addr(p.email) = a or exists (select 1 from jsonb_each_text(p.handles) h where norm_addr(h.value) = a)))
      or exists (select 1 from touches t, regexp_split_to_table(coalesce(t.details->>'to', ''), '[,;]') as r(addr)
                  where t.item_id = p_item and t.channel = 'email' and norm_addr(r.addr) = a);
end $function$;
CREATE OR REPLACE FUNCTION public.type_stamp(p_type text, p_kind version_kind)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when exists (select 1 from type_versions where lead_source = p_type and kind = p_kind)
              then coalesce((select version from type_versions where lead_source = p_type and kind = p_kind and status = 'live'), 0) end $function$;
CREATE OR REPLACE FUNCTION public.type_versions_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'type version %/%/% is history and is never deleted', old.lead_source, old.kind, old.version;
  end if;
  if new.lead_source is distinct from old.lead_source or new.kind is distinct from old.kind or new.version is distinct from old.version
     or new.spec_path is distinct from old.spec_path or new.changelog is distinct from old.changelog
     or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception 'type version %/%/% is immutable: only status, live_at and retired_at move; a change is a new version', old.lead_source, old.kind, old.version;
  end if;
  if new.status = 'live' and new.live_at is null then new.live_at := now(); end if;
  if new.status = 'retired' and new.retired_at is null then new.retired_at := now(); end if;
  return new;
end $function$;

DROP FUNCTION IF EXISTS hunt_event(uuid, text, text, timestamp with time zone, text, text, jsonb, boolean);
DROP FUNCTION IF EXISTS hunt_stamp(uuid, version_kind);
CREATE OR REPLACE VIEW hunt_summary WITH (security_invoker = true) AS SELECT id, workspace_id, lead_source AS hunt_type, lane, source, job_id, stop_reason, sends, sent_count, timeline FROM lead_summary;
ALTER VIEW hunt_summary OWNER TO eagleeye_owner;
GRANT SELECT ON hunt_summary TO eagle_app;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetops') THEN GRANT SELECT ON hunt_summary, lead_summary TO fleetops; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_eagleeye') THEN GRANT SELECT ON hunt_summary, lead_summary TO nova_eagleeye; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN GRANT SELECT ON hunt_summary, lead_summary TO upwork; END IF;
END $$;

-- queued one-shot work still carries the old keys (hunt_type, huntType, nested): rewrite them in place
UPDATE oneshot_queue SET payload = replace(replace(payload::text, '"huntType"', '"leadSource"'), '"hunt_type"', '"lead_source"')::jsonb WHERE payload::text ~ 'huntType|hunt_type';
