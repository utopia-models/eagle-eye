-- FIVE HUNT TYPES (the owner cards 12-03 ~09:10 ET; research note oneshots_all_1203): upwork, founder, cold_apps, sprint, investor.
--   * The one-shot is the shared build ENGINE under upwork, founder and sprint, never a type. Variants live INSIDE a type (letter arms, VSL versions, master vs tailored resume).
--   * Regional is a MARKET tag (details.market = 'egypt') on cold_apps and founder rows, never a type. Its category stays in subtype and details.category.
--   * job_post (a bag of founder BUILDS and cold-app APPLICATIONS) is split by what each row actually is (rule below); egypt_jobs -> cold_apps (founder when a
--     one-shot was built) + market egypt; funding becomes a SOURCE feeding sprint (details.source = 'funding', its funding_signals extension row stays).
--   * Retired as hunt types: job_post, egypt_jobs, funding, cold_email, subscription, videos (soft-deleted, never hard-deleted). `calls` is not a hunt: it is the
--     Meet/Vexa call-transcript store eagle/calls/vexa_capture.py still writes, so its hunt_types row stays and no Hunts surface lists it.
-- Row rule for job_post (the same function lives in eagle/server/src/hunt_types.ts for a stale writer; keep both in step):
--   built   = one_shot_system, vsl_stage <> none, details.oneshot | script_slug | ready_at | build_started | eagle_live_slot, details.lane in ('founder one-shot','jobs'), or a touch -> founder
--   else an application record (details.application) or the ATS-board sweep (details.poller = 'ats-boards', the apply engine's feed) -> cold_apps
--   else (Himalayas / WWR / HN / Jobicy / YC posts the founder queue reads, rejected or not) -> founder
-- Backup first: hunt_items_bak_0038 (every row touched), hunt_types_bak_0038, one_shot_systems_bak_0038. The old key rides on every moved row as details.legacy_hunt_type.
-- Rollback: update hunt_items h set hunt_type = b.hunt_type, hunt_type_id = b.hunt_type_id, details = b.details, one_shot_system = b.one_shot_system from hunt_items_bak_0038 b where b.id = h.id;
--   update hunt_types t set deleted_at = b.deleted_at from hunt_types_bak_0038 b where b.id = t.id; update one_shot_systems s set hunt_type = b.hunt_type from one_shot_systems_bak_0038 b where b.id = s.id;
--   delete from hunt_types where key in ('founder','sprint') and not exists (select 1 from hunt_items i where i.hunt_type_id = hunt_types.id); then recreate deal_rows from 0027.
create table hunt_items_bak_0038 as select * from hunt_items where hunt_type in ('job_post','egypt_jobs','funding');
create table hunt_types_bak_0038 as select * from hunt_types;
create table one_shot_systems_bak_0038 as select * from one_shot_systems;
alter table hunt_items_bak_0038 enable row level security; alter table hunt_types_bak_0038 enable row level security; alter table one_shot_systems_bak_0038 enable row level security;   -- owner reads, no app role does

-- the two new types, per workspace that held the old ones (owner, dryrun)
insert into hunt_types (workspace_id, key, label, icon, version, extension_table, fields_schema, roost_rules)
select t.workspace_id, 'founder', 'Founder', 'job', '0.2.0', 'job_posts', '{}'::jsonb,
       '{"fit": "startup + remote engineering posts answered with a demo, a Full VSL (the owner''s own take) and a candidate sequence", "kind": "client", "roost_when": {"reply_status": "won"}}'::jsonb
  from hunt_types t where t.key = 'job_post'
on conflict (workspace_id, key) do nothing;
insert into hunt_types (workspace_id, key, label, icon, version, extension_table, fields_schema, roost_rules)
select t.workspace_id, 'sprint', 'Sprint', 'funding', '0.2.0', 'funding_signals', '{}'::jsonb,
       '{"fit": "funded AI teams (raise signals: launch, Form D, news) offered the AI integration sprint with a demo + pitch", "kind": "client", "roost_when": {"reply_status": "won"}}'::jsonb
  from hunt_types t where t.key = 'funding'
on conflict (workspace_id, key) do nothing;
-- cold_apps was created through the metadata API (no migration made it): the migration owns it now, for every workspace that held job_post
insert into hunt_types (workspace_id, key, label, icon, version, extension_table, fields_schema, roost_rules)
select t.workspace_id, 'cold_apps', 'Cold apps', 'job', '0.2.0', 'job_posts', '{}'::jsonb,
       '{"fit": "every fitting remote engineering post at any size gets the application + resume and nothing else; master vs tailored resume is a variant", "kind": "client", "roost_when": {"reply_status": "won"}}'::jsonb
  from hunt_types t where t.key = 'job_post'
on conflict (workspace_id, key) do update set label = 'Cold apps', version = '0.2.0', extension_table = 'job_posts', roost_rules = excluded.roost_rules, deleted_at = null;
update hunt_types set version = '0.2.0' where key in ('upwork', 'investor');

-- the one-shot catalog follows its type
update one_shot_systems set hunt_type = 'founder' where hunt_type = 'job_post';
update one_shot_systems set hunt_type = 'sprint' where hunt_type = 'funding';

-- move the rows (one statement: the unique keys are checked once at its end; the dry run found 0 collisions)
with c as (
  select i.id, i.hunt_type as old_type,
    (i.one_shot_system is not null or i.vsl_stage <> 'none' or i.details ?| array['oneshot','script_slug','ready_at','build_started','eagle_live_slot']
      or i.details->>'lane' in ('founder one-shot','jobs') or exists (select 1 from touches t where t.item_id = i.id)) as built,
    (i.details ? 'application' or i.details->>'poller' = 'ats-boards') as applying
  from hunt_items i where i.hunt_type in ('job_post','egypt_jobs','funding')
), n as (
  select id, old_type, case old_type
      when 'job_post'   then case when built then 'founder' when applying then 'cold_apps' else 'founder' end
      when 'egypt_jobs' then case when built then 'founder' else 'cold_apps' end
      else 'sprint' end as new_type
  from c)
update hunt_items i
   set hunt_type = n.new_type,
       hunt_type_id = (select t.id from hunt_types t where t.workspace_id = i.workspace_id and t.key = n.new_type),
       details = i.details || jsonb_build_object('legacy_hunt_type', n.old_type)
                           || case n.old_type when 'egypt_jobs' then jsonb_build_object('market', 'egypt')
                                              when 'funding' then jsonb_build_object('source', 'funding') else '{}'::jsonb end
  from n where n.id = i.id;

-- retire the old keys (soft: the rows above no longer point at them; calls stays, see the header)
update hunt_types set deleted_at = now() where key in ('job_post','egypt_jobs','funding','cold_email','subscription','videos') and deleted_at is null;

-- the deals view lists hunt rows by type: the types that were job_post (now founder and cold_apps) stay in it
do $$ declare d text; begin
  d := pg_get_viewdef('deal_rows'::regclass);
  d := replace(d, '''job_post''::text', '''job_post''::text, ''founder''::text, ''cold_apps''::text');
  execute 'create or replace view deal_rows as ' || d;
end $$;
