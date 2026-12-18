-- 12-10 JOB-POST LEADS (Eagle, overnight order; Architect review: one store, beside hunt_items / touches / replies, keyed by the company = the lead).
-- company_campaign holds the campaign state of one lead (companies.id; the web domain lives on companies.domain, the Twenty id is carried here when known):
-- /for page, size band, the contact picked for that band, Email 1 status. Writer: oneshot/founder/job_leads.py (role upwork). ADDITIVE ONLY.
CREATE TABLE IF NOT EXISTS company_campaign (
  company_id    uuid PRIMARY KEY REFERENCES companies(id),
  workspace_id  uuid,
  name_key      text,
  company       text NOT NULL,
  domain        text,
  twenty_id     text,
  role          text,
  job_url       text,
  source        text,
  posted_at     text,
  first_seen_at text,
  n_open        integer NOT NULL DEFAULT 1,
  headcount     integer,
  band          text CHECK (band IN ('xs', 'm', 'l')),
  size_why      text,
  slug          text,
  for_url       text,
  page_at       text,
  contact       jsonb,
  contact_at    text,
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'paged', 'contacted', 'sent', 'nocontact', 'held', 'excluded')),
  why           text,
  sent_at       text,
  sent_ref      text,
  created_at    text,
  updated_at    text
);
CREATE INDEX IF NOT EXISTS company_campaign_status ON company_campaign (workspace_id, status, first_seen_at DESC);

-- the workspace follows the company, so a writer never states it
CREATE OR REPLACE FUNCTION company_campaign_ws() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.workspace_id IS NULL THEN SELECT workspace_id INTO NEW.workspace_id FROM companies WHERE id = NEW.company_id; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS company_campaign_ws_trg ON company_campaign;
CREATE TRIGGER company_campaign_ws_trg BEFORE INSERT ON company_campaign FOR EACH ROW EXECUTE FUNCTION company_campaign_ws();

ALTER TABLE company_campaign ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_campaign FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_all ON company_campaign;
CREATE POLICY owner_all ON company_campaign FOR ALL TO eagleeye_owner USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS ws_isolation ON company_campaign;
CREATE POLICY ws_isolation ON company_campaign FOR ALL TO eagle_app
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON company_campaign TO eagle_app;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT SELECT, INSERT, UPDATE ON company_campaign TO upwork;
    DROP POLICY IF EXISTS upwork_leads ON company_campaign;
    CREATE POLICY upwork_leads ON company_campaign FOR ALL TO upwork USING (true) WITH CHECK (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetops') THEN
    GRANT SELECT ON company_campaign TO fleetops;
    DROP POLICY IF EXISTS fleetops_read ON company_campaign;
    CREATE POLICY fleetops_read ON company_campaign FOR SELECT TO fleetops USING (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_eagleeye') THEN
    GRANT SELECT ON company_campaign TO nova_eagleeye;
    DROP POLICY IF EXISTS nova_eagleeye_read ON company_campaign;
    CREATE POLICY nova_eagleeye_read ON company_campaign FOR SELECT TO nova_eagleeye USING (true);
  END IF;
END $$;
