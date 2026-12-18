-- UTO-12811: the job-post lead campaign past Email 1 (oneshot/founder/job_leads.py, role upwork). ADDITIVE ONLY.
--  * Email 2 (day 3) and Email 3 (day 7) of the sequence, each with its Message-ID receipt and the kit entries its copy was copied from (copy-draft lane founder_email).
--  * The LinkedIn touch for a non-founder contact: the li-dm desk worker order it was written as, and the desk's own result (its receipt).
--  * The one-shot demo and the video the lead's /for page and Email 1 link, when one exists.
--  * company_coverage gains leads-created-per-hour (last hour, last 24 h, the 24 h hourly mean) and the sequence counts, for the daily digest.
ALTER TABLE company_campaign
  ADD COLUMN IF NOT EXISTS demo_url   text,
  ADD COLUMN IF NOT EXISTS video_url  text,
  ADD COLUMN IF NOT EXISTS e2_at      text,
  ADD COLUMN IF NOT EXISTS e2_ref     text,
  ADD COLUMN IF NOT EXISTS e3_at      text,
  ADD COLUMN IF NOT EXISTS e3_ref     text,
  ADD COLUMN IF NOT EXISTS kit_refs   text,
  ADD COLUMN IF NOT EXISTS seq_why    text,
  ADD COLUMN IF NOT EXISTS li_order   text,
  ADD COLUMN IF NOT EXISTS li_state   text,
  ADD COLUMN IF NOT EXISTS li_at      text,
  ADD COLUMN IF NOT EXISTS li_result  text;
CREATE INDEX IF NOT EXISTS company_campaign_created ON company_campaign (created_at DESC);

-- a follow-up is never sent to someone who already answered: job_leads reads the reply store by sender before Email 2 and Email 3
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT SELECT ON replies TO upwork;
    DROP POLICY IF EXISTS upwork_reply_read ON replies;
    CREATE POLICY upwork_reply_read ON replies FOR SELECT TO upwork USING (true);
  END IF;
END $$;

-- created_at is the writer's ISO text (job_leads.now_z, UTC 'Z'): compared as text, so one malformed value never breaks the view
-- the view keeps every column it had, in order (CREATE OR REPLACE VIEW may only add columns at the end)
CREATE OR REPLACE VIEW company_coverage WITH (security_invoker = true) AS
  SELECT w.id AS workspace_id, w.slug,
    (SELECT count(*) FROM companies c WHERE c.workspace_id = w.id AND c.deleted_at IS NULL) AS companies,
    (SELECT count(*) FROM companies c WHERE c.workspace_id = w.id AND c.deleted_at IS NULL AND c.domain IS NOT NULL) AS companies_with_domain,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL) AS hunt_items,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL AND h.company_id IS NOT NULL) AS hunt_items_linked,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL AND company_name_is_placeholder(h.target)) AS hunt_items_no_company_identity,
    (SELECT count(*) FROM job_posts j WHERE j.workspace_id = w.id) AS job_posts,
    (SELECT count(*) FROM job_posts j JOIN hunt_items h ON h.id = j.item_id WHERE j.workspace_id = w.id AND h.company_id IS NOT NULL) AS job_posts_linked,
    (SELECT count(*) FROM people p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL) AS people,
    (SELECT count(*) FROM people p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL AND p.company_id IS NOT NULL) AS people_linked,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id) AS leads,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.created_at >= to_char((now() - interval '1 hour') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS leads_last_hour,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.created_at >= to_char((now() - interval '24 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS leads_24h,
    (SELECT round(count(*) / 24.0, 1) FROM company_campaign k WHERE k.workspace_id = w.id AND k.created_at >= to_char((now() - interval '24 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS leads_per_hour_24h,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.source = 'upwork') AS leads_upwork,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.sent_ref IS NOT NULL) AS leads_e1_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.e2_ref IS NOT NULL) AS leads_e2_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.e3_ref IS NOT NULL) AS leads_e3_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.li_state = 'done') AS leads_li_done
  FROM workspaces w;
