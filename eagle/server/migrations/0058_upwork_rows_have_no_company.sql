-- Upwork hunt rows name the job post (or "Upwork client · country"), never the hiring company, so they are not company-first leads.
-- Part of #11917. Detach and drop the companies the 0056 resolver made from job titles; the trigger now skips the upwork lane.
CREATE OR REPLACE FUNCTION hunt_items_company_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_id IS NULL AND NEW.hunt_type <> 'upwork' THEN
    NEW.company_id := resolve_company(NEW.workspace_id, NEW.target, NULLIF(NEW.details->>'domain', ''),
                        coalesce(NEW.details->>'link', NEW.details->>'url'), 'apply_url');
  END IF;
  RETURN NEW;
END $$;
WITH bad AS (
  SELECT c.id FROM companies c
   WHERE c.deleted_at IS NULL AND c.domain IS NULL
     AND EXISTS (SELECT 1 FROM hunt_items h WHERE h.company_id = c.id AND h.hunt_type = 'upwork')
     AND NOT EXISTS (SELECT 1 FROM hunt_items h WHERE h.company_id = c.id AND h.hunt_type <> 'upwork')
     AND NOT EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id) AND NOT EXISTS (SELECT 1 FROM roosts r WHERE r.company_id = c.id)
), d AS (UPDATE hunt_items SET company_id = NULL WHERE hunt_type = 'upwork' AND company_id IN (SELECT id FROM bad) RETURNING 1)
UPDATE companies SET deleted_at = now() WHERE id IN (SELECT id FROM bad);
