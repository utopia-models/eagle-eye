-- UTO-23442: ONE counter (eagle/leads/lead_counts.py) for every reader. The counting role `upwork` read 0 rows of job_applications (2,276 as eagle)
-- and funnel.py failed as upwork on deal_events: row-level security hid both. READ ONLY, no write. ADDITIVE.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT SELECT ON job_applications, deal_events, workspaces, companies TO upwork;
    DROP POLICY IF EXISTS upwork_read ON job_applications;
    CREATE POLICY upwork_read ON job_applications FOR SELECT TO upwork USING (true);
    DROP POLICY IF EXISTS upwork_read ON deal_events;
    CREATE POLICY upwork_read ON deal_events FOR SELECT TO upwork USING (true);
  END IF;
END $$;
