-- Rename S1 (fleet#14327, Part of #14135): the DB flip, Parallel Change (martinfowler.com/bliki/ParallelChange.html), contract-ready.
-- hunt_items becomes the real table `leads` (columns hunt_type_id -> lead_source_id, hunt_type -> lead_source); hunt_types becomes `lead_sources`.
-- The old names live on as auto-updatable compatibility views with the OLD column names (security_invoker, so RLS on the table applies to the caller),
-- so every reader and writer that still says hunt_items / hunt_type keeps working until the readback shows none is left; S5 drops the views.
-- Idempotent: does nothing once hunt_items is a view. One transaction: any failed check raises and rolls the whole flip back.
DO $mig$
DECLARE n_before bigint; n_after bigint; f text;
BEGIN
  IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.hunt_items')) IS DISTINCT FROM 'r' THEN RETURN; END IF;
  SET LOCAL lock_timeout = '5s';
  LOCK TABLE hunt_items, hunt_types IN ACCESS EXCLUSIVE MODE;
  SELECT count(*) INTO n_before FROM hunt_items;
  DROP VIEW IF EXISTS leads; DROP VIEW IF EXISTS lead_sources;
  ALTER TABLE hunt_items RENAME TO leads;
  ALTER TABLE hunt_types RENAME TO lead_sources;
  ALTER TABLE leads RENAME COLUMN hunt_type_id TO lead_source_id;
  ALTER TABLE leads RENAME COLUMN hunt_type TO lead_source;
  -- the row triggers read NEW.hunt_type: rewrite them for the renamed column
  FOR f IN SELECT pg_get_functiondef(p.oid) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
           AND p.proname IN ('hunt_items_one_shot_system','hunt_items_versions_guard','hunt_event_applied','hunt_items_company_first')
  LOOP EXECUTE regexp_replace(f, 'new\.hunt_type\M', 'new.lead_source', 'gi'); END LOOP;
  CREATE VIEW hunt_items WITH (security_invoker = true) AS
    SELECT id, workspace_id, lead_source_id AS hunt_type_id, lead_source AS hunt_type, external_id, person_id, company_id, target, signal, signal_at,
           found_at, fit, stage, vsl_stage, reply_status, backend_agent, frontend_agent, account_id, details, created_by, created_at, updated_at,
           deleted_at, subtype, one_shot_system, job_id, source, stop_reason, sends, kit_refs, video, lane, build_version, video_version
      FROM leads;
  CREATE VIEW hunt_types WITH (security_invoker = true) AS SELECT * FROM lead_sources;
  ALTER VIEW hunt_items OWNER TO eagleeye_owner; ALTER VIEW hunt_types OWNER TO eagleeye_owner;
  GRANT SELECT, INSERT, UPDATE ON hunt_items, hunt_types TO eagle_app;
  GRANT SELECT ON hunt_items, hunt_types TO upwork, nova_eagleeye, fleetops;
  -- checks (live): same rows through the old name; an old-name write path (insert ... on conflict, with the row triggers) works
  SELECT count(*) INTO n_after FROM hunt_items;
  IF n_after <> n_before THEN RAISE EXCEPTION 'leads flip: % rows before, % through hunt_items', n_before, n_after; END IF;
  INSERT INTO hunt_items (workspace_id, hunt_type_id, hunt_type, external_id, target, signal, signal_at)
    SELECT workspace_id, hunt_type_id, hunt_type, external_id, target, signal, signal_at FROM hunt_items LIMIT 1
    ON CONFLICT (workspace_id, hunt_type, external_id) DO NOTHING;
END
$mig$;
