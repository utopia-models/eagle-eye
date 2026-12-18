-- 12-10 RENAME hunts -> Leads, roosts -> Accounts, PHASE 1 EXPAND (the owner cards 936918db + 74294207; Part of #11917).
-- Parallel Change (martinfowler.com/bliki/ParallelChange.html) + GitLab "rename a table with a view" (docs.gitlab.com/development/database/rename_database_tables).
-- Tonight is read-only and additive: the NEW names are views over the OLD tables (the live writers keep the old names; no table, column,
-- function or trigger is altered). Phase 2 moves callers to the new names; phase 3 renames the real tables, flips the views the other
-- way and drops them after the 7-day zero-traffic soak (fleet.legacy_name_traffic). security_invoker keeps row-level security
-- (ws_isolation on eagle_app) applying to the caller exactly as on the table. SELECT only, to the roles that read the old names.
-- Idempotent (CREATE OR REPLACE): safe to run by hand and again by `npm run migrate`.
CREATE OR REPLACE VIEW leads WITH (security_invoker = true) AS
  SELECT id, workspace_id, hunt_type_id AS lead_source_id, hunt_type AS lead_source, external_id, person_id, company_id, target, signal,
         signal_at, found_at, fit, stage, vsl_stage, reply_status, backend_agent, frontend_agent, roost_id AS account_id, details,
         created_by, created_at, updated_at, deleted_at, subtype, one_shot_system, job_id, source, stop_reason, sends, kit_refs,
         video, lane, build_version, video_version
    FROM hunt_items;
CREATE OR REPLACE VIEW lead_sources WITH (security_invoker = true) AS
  SELECT id, workspace_id, key, label, icon, version, extension_table, fields_schema, roost_rules AS account_rules,
         created_at, updated_at, deleted_at, video_kind, ladder
    FROM hunt_types;
CREATE OR REPLACE VIEW accounts WITH (security_invoker = true) AS
  SELECT id, workspace_id, person_id, company_id, kind, status, source_item_id, roosted_at AS converted_at, value_cents, notes,
         created_at, updated_at, deleted_at, stage, origin, paid_cents, pending_cents, connected_at, connected_via
    FROM roosts;
CREATE OR REPLACE VIEW account_systems WITH (security_invoker = true) AS
  SELECT id, workspace_id, roost_id AS account_id, key, name, status, description, created_at, updated_at, deleted_at
    FROM roost_systems;
CREATE OR REPLACE VIEW account_devices WITH (security_invoker = true) AS
  SELECT id, workspace_id, roost_id AS account_id, system_id, tailnet_node_id, hostname, tailnet_ip, os, status, last_seen_at,
         created_at, updated_at, deleted_at
    FROM roost_devices;
CREATE OR REPLACE VIEW account_rows WITH (security_invoker = true) AS
  SELECT id, workspace_id, kind, status, roosted_at AS converted_at, value_cents, full_name, company, came_from, last_activity,
         stage, origin, paid_cents, pending_cents
    FROM roost_rows;
CREATE OR REPLACE VIEW account_timeline WITH (security_invoker = true) AS
  SELECT roost_id AS account_id, id, workspace_id, item_id, type, actor, data, at, hunt_type AS lead_source
    FROM roost_timeline;
CREATE OR REPLACE VIEW lead_summary WITH (security_invoker = true) AS
  SELECT id, workspace_id, hunt_type AS lead_source, lane, source, job_id, stop_reason, sends, sent_count, timeline
    FROM hunt_summary;
GRANT SELECT ON leads, lead_sources, accounts, account_systems, account_devices, account_rows, account_timeline TO eagle_app;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetops') THEN
    GRANT SELECT ON leads, lead_sources, accounts, account_systems, account_devices, account_rows, account_timeline TO fleetops;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_eagleeye') THEN
    GRANT SELECT ON leads, lead_sources, accounts, account_systems, account_devices, account_rows, account_timeline TO nova_eagleeye;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT SELECT ON leads, lead_sources, accounts, account_systems, account_devices, account_rows, account_timeline TO upwork;
  END IF;
END $$;
