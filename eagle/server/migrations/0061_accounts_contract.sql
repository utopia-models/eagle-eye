-- Part of #11917: roosts -> Accounts, CONTRACT (the owner 12-10 22:30 Cairo: "Change the name to Accounts, remove roosts entirely"; the 7-day soak is cancelled).
-- The expand views (0055) go; the real tables, columns, views, functions and stored words take the new names. Hunt-side names are untouched.
SET LOCAL lock_timeout = '20s';
SET LOCAL lock_timeout = '20s';
DROP VIEW IF EXISTS accounts, account_systems, account_devices, account_rows, account_timeline;

ALTER TABLE roosts RENAME TO accounts;
ALTER TABLE roost_systems RENAME TO account_systems;
ALTER TABLE roost_devices RENAME TO account_devices;
ALTER VIEW roost_rows RENAME TO account_rows;
ALTER VIEW roost_timeline RENAME TO account_timeline;

ALTER TABLE accounts RENAME COLUMN roosted_at TO converted_at;
ALTER TABLE hunt_items RENAME COLUMN roost_id TO account_id;
ALTER TABLE touches RENAME COLUMN roost_id TO account_id;
ALTER TABLE events RENAME COLUMN roost_id TO account_id;
ALTER TABLE next_steps RENAME COLUMN roost_id TO account_id;
ALTER TABLE replies RENAME COLUMN roost_id TO account_id;
ALTER TABLE account_systems RENAME COLUMN roost_id TO account_id;
ALTER TABLE account_devices RENAME COLUMN roost_id TO account_id;
ALTER TABLE hunt_types RENAME COLUMN roost_rules TO account_rules;
DO $$ BEGIN
  IF to_regclass('public.hunt_items_bak_0050') IS NOT NULL THEN ALTER TABLE hunt_items_bak_0050 RENAME COLUMN roost_id TO account_id; END IF;
  IF to_regclass('public.hunt_types_bak_0050') IS NOT NULL THEN ALTER TABLE hunt_types_bak_0050 RENAME COLUMN roost_rules TO account_rules; END IF;
END $$;
ALTER VIEW account_rows RENAME COLUMN roosted_at TO converted_at;
ALTER VIEW account_timeline RENAME COLUMN roost_id TO account_id;

-- the stage word: hunt_items.stage 'roosted' -> 'converted' (two CHECKs name it)
ALTER TABLE hunt_items DROP CONSTRAINT hunt_items_stage_check, DROP CONSTRAINT hunt_items_check;
UPDATE hunt_items SET stage = 'converted' WHERE stage = 'roosted';
ALTER TABLE hunt_items ADD CONSTRAINT hunt_items_stage_check CHECK (stage = ANY (ARRAY['new'::text, 'qualified'::text, 'one_shot'::text, 'sent'::text, 'replied'::text, 'converted'::text, 'passed'::text]));
ALTER TABLE hunt_items ADD CONSTRAINT hunt_items_check CHECK ((stage = 'converted') = (account_id IS NOT NULL));

-- objects whose NAME carries the old word: indexes, constraints, triggers, functions (renamed in place, so triggers and policies follow)
DO $$
DECLARE r record; n text;
BEGIN
  FOR r IN SELECT c.relname AS idx FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'i' AND c.relname ILIKE '%roost%' LOOP
    EXECUTE format('ALTER INDEX public.%I RENAME TO %I', r.idx, regexp_replace(regexp_replace(r.idx, 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi'));
  END LOOP;
  FOR r IN SELECT c.conname, c.conrelid::regclass AS tbl FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace AND c.conname ILIKE '%roost%' AND c.contype <> 'n' LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tbl, r.conname, regexp_replace(regexp_replace(r.conname, 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi'));
  END LOOP;
  FOR r IN SELECT t.tgname, t.tgrelid::regclass AS tbl FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname ILIKE '%roost%' LOOP
    EXECUTE format('ALTER TRIGGER %I ON %s RENAME TO %I', r.tgname, r.tbl, regexp_replace(regexp_replace(r.tgname, 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi'));
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ILIKE '%roost%' LOOP
    EXECUTE format('ALTER FUNCTION %s RENAME TO %I', r.sig, regexp_replace(regexp_replace(r.proname, 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi'));
  END LOOP;
END $$;

-- function bodies that name the old tables, columns, stage and event types. A parameter name may change, which CREATE OR REPLACE refuses:
-- drop the function (the triggers that call it are dropped with CASCADE and recreated from their own definition) and create it again.
DO $$
DECLARE r record; trg record; fixed text;
BEGIN
  FOR r IN SELECT p.oid, p.oid::regprocedure AS sig, pg_get_functiondef(p.oid) AS def FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ILIKE '%roost%' OR p.pronamespace = 'public'::regnamespace AND pg_get_functiondef(p.oid) ILIKE '%roost%' LOOP
    fixed := regexp_replace(regexp_replace(regexp_replace(r.def, 'roosted', 'converted', 'gi'), 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi');
    CREATE TEMP TABLE IF NOT EXISTS _trg (def text) ON COMMIT DROP;
    DELETE FROM _trg;
    INSERT INTO _trg SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t WHERE t.tgfoid = r.oid AND NOT t.tgisinternal;
    EXECUTE format('DROP FUNCTION %s CASCADE', r.sig);
    EXECUTE fixed;
    FOR trg IN SELECT def FROM _trg LOOP EXECUTE trg.def; END LOOP;
  END LOOP;
END $$;

-- views whose definition names the stage word
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname, pg_get_viewdef(c.oid) AS def FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'v' AND pg_get_viewdef(c.oid) ILIKE '%roost%' LOOP
    EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s', r.relname, regexp_replace(regexp_replace(regexp_replace(r.def, 'roosted', 'converted', 'gi'), 'roosts', 'accounts', 'gi'), 'roost', 'account', 'gi'));
  END LOOP;
END $$;

-- stored words: event types and data keys (the ledger is append-only by trigger; this is a one-time vocabulary rewrite, row count untouched)
ALTER TABLE events DISABLE TRIGGER events_append_only;
UPDATE events SET type = 'item.converted' WHERE type = 'item.roosted';
UPDATE events SET type = regexp_replace(type, '^roost\.', 'account.') WHERE type LIKE 'roost.%';
UPDATE events SET data = (data - 'roost_id') || jsonb_build_object('account_id', data -> 'roost_id') WHERE data ? 'roost_id';
UPDATE events SET data = (data - 'roosted_at') || jsonb_build_object('converted_at', data -> 'roosted_at') WHERE data ? 'roosted_at';
ALTER TABLE events ENABLE TRIGGER events_append_only;
UPDATE hunt_types SET account_rules = (account_rules - 'roost_when') || jsonb_build_object('account_when', account_rules -> 'roost_when') WHERE account_rules ? 'roost_when';
UPDATE api_keys SET scopes = ARRAY(SELECT replace(s, 'roosts:', 'accounts:') FROM unnest(scopes) AS s) WHERE EXISTS (SELECT 1 FROM unnest(scopes) AS s WHERE s LIKE 'roosts:%');
UPDATE videos SET used_in = replace(used_in::text, '"roostId"', '"accountId"')::jsonb WHERE used_in::text LIKE '%"roostId"%';
