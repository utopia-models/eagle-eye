-- Eagle products step 8 (Part of #8893): the workspace model is the one the schema already had (0001: workspaces + workspace_id on every product table + RLS).
-- Additive only: a demo flag (a demo workspace is readable by anyone, read-only, and holds made-up rows) and 'import' as a lead source for POST /api/v2/leads/import.
-- pipelines / pipeline_stages stay shared reference config (the stage vocabulary), not tenant data.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
-- the lead table is `leads` after the rename flip (0078), `hunt_items` before it: widen the source check on whichever is the real table
DO $mig$
DECLARE t text := CASE WHEN (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.leads')) = 'r' THEN 'leads' ELSE 'hunt_items' END;
BEGIN
  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS hunt_items_source_check', t);
  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS leads_source_check', t);
  EXECUTE format($c$ALTER TABLE %I ADD CONSTRAINT %I CHECK (source = ANY (ARRAY['upwork','ats','cold','funding','investor','manual','linkedin','greenhouse','lever','wwr','import']))$c$, t, t || '_source_check');
END $mig$;
