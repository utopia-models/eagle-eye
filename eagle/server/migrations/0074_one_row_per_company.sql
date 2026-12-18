-- Leads review step 12b (Part of #8893, root cause B8): ONE active hunt_items row per company in the founder/cold_apps lanes. A new posting at a known company adds a ROLE
-- (details.roles[]) to that lead, never a row. Idempotent: applied live first, the boot-time migrate run finds nothing left to do.
-- 1. (founder/cold_apps rows only throughout) rows stored only to show "Dropped at intake" (new, never applied to, no build, no touch): soft-deleted; the intake stops storing them (ats_intake.py, poll.py).
update hunt_items h set deleted_at = now(), details = h.details || '{"deleted_by": "0074_one_row_per_company: failed the intake fit filter"}'::jsonb
 where h.deleted_at is null and h.hunt_type in ('founder', 'cold_apps') and h.stage = 'new' and h.account_id is null
   and (h.details->>'fit_ok' = 'false' or h.details ? 'reject_reason') and not (h.details ? 'application')
   and not exists (select 1 from oneshot_jobs o where o.hunt_id = h.id) and not exists (select 1 from touches t where t.item_id = h.id);

-- 2. merge: the row with the most progress per (workspace, company slug = company_name_key(target)) survives; the others are soft-deleted into it and their roles are listed on the survivor.
create temp table _lead_merge on commit drop as
with live as (
  select h.id, h.workspace_id, company_name_key(h.target) slug, h.created_at,
         (h.account_id is not null) has_account,
         exists (select 1 from oneshot_jobs o where o.hunt_id = h.id) has_job,
         exists (select 1 from touches t where t.item_id = h.id and t.status = 'sent') has_sent,
         exists (select 1 from touches t where t.item_id = h.id) has_touch,
         coalesce(h.details->'application'->>'submitted' = 'true', false) applied,
         (h.details ? 'application') has_app,
         coalesce(array_position(array['new','qualified','one_shot','sent','replied','converted'], h.stage), 0) srank, h.sends
    from hunt_items h
   where h.deleted_at is null and h.hunt_type in ('founder', 'cold_apps') and company_name_key(h.target) is not null),
ranked as (
  select l.*, first_value(l.id) over w as winner_id, row_number() over w as rn
    from live l
  window w as (partition by l.workspace_id, l.slug
               order by l.has_account desc, l.has_job desc, l.has_sent desc, l.has_touch desc, l.applied desc, l.has_app desc, l.srank desc, l.sends desc, l.created_at, l.id))
select id as loser_id, winner_id from ranked where rn > 1;

create index on _lead_merge (loser_id);
create index on _lead_merge (winner_id);
analyze _lead_merge;
-- the survivor's role list: its own role first, then every merged row's (a role is keyed by its external_id)
update hunt_items w set details = w.details || jsonb_build_object('roles', r.roles)
  from (select g.winner_id, jsonb_agg(jsonb_build_object('role', x.signal, 'external_id', x.external_id, 'link', coalesce(x.details->>'link', x.external_id),
               'hunt_type', x.hunt_type, 'job_id', x.job_id, 'stage', x.stage, 'application_state', coalesce(x.details->'application'->>'state', x.details->'application'->>'status'),
               'hunt_id', x.id, 'signal_at', x.signal_at) order by (x.id = g.winner_id) desc, x.signal_at) roles
          from (select winner_id, winner_id as member from _lead_merge union select winner_id, loser_id from _lead_merge) g
          join hunt_items x on x.id = g.member
         group by g.winner_id) r
 where w.id = r.winner_id;

-- a survivor with no application takes the best one of the merged rows (submitted first)
update hunt_items w set details = w.details || jsonb_build_object('application', a.app)
  from (select distinct on (m.winner_id) m.winner_id, l.details->'application' app
          from _lead_merge m join hunt_items l on l.id = m.loser_id where l.details ? 'application'
         order by m.winner_id, (l.details->'application'->>'submitted' = 'true') desc, l.signal_at desc) a
 where w.id = a.winner_id and not (w.details ? 'application');

update hunt_items w set sends = w.sends + s.n from (select m.winner_id, sum(l.sends) n from _lead_merge m join hunt_items l on l.id = m.loser_id group by 1) s where w.id = s.winner_id and s.n > 0;

-- repoint everything that follows the lead (events is append-only: its history keeps the old id, which stays readable on the soft-deleted row)
update touches t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update oneshot_jobs t set hunt_id = m.winner_id from _lead_merge m where t.hunt_id = m.loser_id;
update replies t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update job_applications t set hunt_item_id = m.winner_id from _lead_merge m where t.hunt_item_id = m.loser_id;
update deal_events t set hunt_item_id = m.winner_id from _lead_merge m where t.hunt_item_id = m.loser_id;
update next_steps t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update proposal_tracker t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update viewers t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update one_shots t set item_id = m.winner_id from _lead_merge m where t.item_id = m.loser_id;
update accounts t set source_item_id = m.winner_id from _lead_merge m where t.source_item_id = m.loser_id;
update ab_assignments t set item_id = m.winner_id from _lead_merge m
 where t.item_id = m.loser_id and not exists (select 1 from ab_assignments b where b.workspace_id = t.workspace_id and b.experiment = t.experiment and b.item_id = m.winner_id);

update hunt_items h set deleted_at = now(), details = h.details || jsonb_build_object('merged_into', m.winner_id)
  from _lead_merge m where h.id = m.loser_id;

-- 3. the key: one active row per company in the founder/cold_apps lanes (Upwork rows are per posting and a tenant's job_post/application rows are per role: both stay out)
create unique index if not exists hunt_items_one_per_company on hunt_items (workspace_id, company_name_key(target))
  where deleted_at is null and hunt_type in ('founder', 'cold_apps') and company_name_key(target) is not null;

-- 4. the 0050 backups: nothing references them (no view, function or foreign key), checked 12-12
drop table if exists hunt_items_bak_0050, hunt_types_bak_0050, hunt_migration_0050_ambiguous;

-- 5. the upsert path (hunts.ts upsertHuntItem): a posting at a company that already has its lead row adds a ROLE to it and returns that row, never a second row.
-- The row comes back as a hunt_items row; app.lead_merge says `updated` or `unchanged` for the caller. An empty result means "no lead for this company yet: insert".
create or replace function lead_merge(ws uuid, p jsonb) returns setof hunt_items language plpgsql as $$
declare k hunt_items; ht text := p->>'huntType'; ext text := p->>'externalId'; own uuid; roles jsonb; d jsonb; ent jsonb; app jsonb; ok boolean;
begin
  perform set_config('app.lead_merge', '', true);
  if ht is null or ht not in ('founder', 'cold_apps') or company_name_key(p->>'target') is null then return; end if;
  select * into k from hunt_items where workspace_id = ws and deleted_at is null and hunt_type in ('founder', 'cold_apps')
     and company_name_key(target) = company_name_key(p->>'target') limit 1 for update;
  if not found then return; end if;
  select id into own from hunt_items where workspace_id = ws and hunt_type = ht and external_id = ext;
  if own = k.id then return; end if;
  d := coalesce(k.details, '{}'::jsonb);
  roles := case when jsonb_typeof(d->'roles') = 'array' and jsonb_array_length(d->'roles') > 0 then d->'roles'
    else jsonb_build_array(jsonb_build_object('role', k.signal, 'external_id', k.external_id, 'link', coalesce(k.details->>'link', k.external_id), 'hunt_type', k.hunt_type,
           'job_id', k.job_id, 'stage', k.stage, 'application_state', k.details->'application'->>'state', 'hunt_id', k.id, 'signal_at', k.signal_at)) end;
  app := p->'details'->'application';
  ent := jsonb_strip_nulls(jsonb_build_object('role', p->>'signal', 'external_id', ext, 'link', coalesce(p->'details'->>'link', p->'details'->>'url', ext), 'hunt_type', ht,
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
    update hunt_items set details = d where id = k.id returning * into k;
    perform set_config('app.lead_merge', 'updated', true);
  else
    perform set_config('app.lead_merge', 'unchanged', true);
  end if;
  return next k;
end $$;
