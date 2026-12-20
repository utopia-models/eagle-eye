-- UTO-23442: company_coverage counts Email 1/2/3 with the same predicate as eagle/leads/lead_counts.py (timestamp non-empty), not the receipt columns.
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
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND coalesce(k.sent_at,'') <> '') AS leads_e1_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND coalesce(k.e2_at,'') <> '') AS leads_e2_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND coalesce(k.e3_at,'') <> '') AS leads_e3_sent,
    (SELECT count(*) FROM company_campaign k WHERE k.workspace_id = w.id AND k.li_state = 'done') AS leads_li_done
  FROM workspaces w;
