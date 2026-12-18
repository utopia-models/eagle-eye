-- 12-09: li-desk-worker (user upwork) writes each LinkedIn touch into hunt_items.details.sequence (what Eagle Eye shows).
-- The grant lived only on the box and was lost; every run failed "permission denied for table hunt_items". Column-scoped.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT USAGE ON SCHEMA public TO upwork;
    GRANT SELECT ON hunt_items TO upwork;
    GRANT UPDATE (details, updated_at) ON hunt_items TO upwork;
  END IF;
END $$;
