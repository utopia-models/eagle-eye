-- Leads review step 12b (Part of #8893): ONE status on the lead row, derived from the joins, never stored: demo_url (oneshot_jobs), application_state (details.application),
-- email_state (email touches) and lead_status. New columns are appended; the existing ones keep their positions.
CREATE OR REPLACE VIEW feed_rows AS
SELECT i.id,
    i.workspace_id,
    i.hunt_type,
    t.icon AS hunt_icon,
    i.target,
    i.signal,
    i.signal_at,
    i.found_at,
    ft.first_sent_at,
    round(EXTRACT(epoch FROM i.found_at - i.signal_at) / 60.0, 1) AS find_lag_minutes,
    round(EXTRACT(epoch FROM ft.first_sent_at - i.signal_at) / 60.0, 1) AS speed_to_lead_minutes,
    os.status AS one_shot_status,
    i.stage,
    i.vsl_stage,
    i.reply_status,
    i.fit,
    i.backend_agent,
    i.frontend_agent,
    i.details,
    i.updated_at,
    i.subtype,
    t.label AS hunt_label,
    i.one_shot_system,
    i.source,
    i.stop_reason,
    i.sends,
    i.kit_refs,
    i.video,
    i.job_id,
    i.lane,
    oj.demo_url,
    CASE WHEN (i.details -> 'application' ->> 'submitted') = 'true' OR (i.details -> 'application' ->> 'state') = 'submitted' THEN 'applied'
         WHEN (i.details -> 'application' ->> 'state') LIKE 'prepared%' THEN 'prepared'
         ELSE i.details -> 'application' ->> 'state' END AS application_state,
    em.email_state,
    CASE WHEN i.reply_status <> 'none' THEN i.reply_status
         WHEN em.email_state = 'sent' THEN 'emailed'
         WHEN oj.demo_url IS NOT NULL AND ((i.details -> 'application' ->> 'submitted') = 'true' OR (i.details -> 'application' ->> 'state') = 'submitted') THEN 'applied, demo ready'
         WHEN oj.demo_url IS NOT NULL THEN 'demo ready'
         WHEN (i.details -> 'application' ->> 'submitted') = 'true' OR (i.details -> 'application' ->> 'state') = 'submitted' THEN 'applied'
         ELSE 'found' END AS lead_status
   
FROM hunt_items i
     JOIN hunt_types t ON t.id = i.hunt_type_id
     LEFT JOIN LATERAL ( SELECT min(x.sent_at) AS first_sent_at
           FROM touches x
          WHERE x.item_id = i.id AND x.status = 'sent'::text) ft ON true
     LEFT JOIN LATERAL ( SELECT o.status
           FROM one_shots o
          WHERE o.item_id = i.id AND o.deleted_at IS NULL
          ORDER BY o.id DESC
         LIMIT 1) os ON true
        LEFT JOIN LATERAL ( SELECT o.doc ->> 'demo_url' AS demo_url
            FROM oneshot_jobs o
           WHERE o.hunt_id = i.id AND o.ready_at IS NOT NULL AND o.doc ->> 'demo_url' IS NOT NULL
           ORDER BY o.ready_at DESC
          LIMIT 1) oj ON true
      LEFT JOIN LATERAL ( SELECT CASE WHEN bool_or(x.status = 'sent') THEN 'sent' WHEN bool_or(x.status = 'bounced') THEN 'bounced'
                                      WHEN bool_or(x.status IN ('queued', 'drafted')) THEN 'queued' WHEN bool_or(x.status IN ('error', 'error_final')) THEN 'error' END AS email_state
            FROM touches x
           WHERE x.item_id = i.id AND x.channel = 'email') em ON true
   WHERE i.deleted_at IS NULL AND (i.stage <> ALL (ARRAY['converted'::text, 'passed'::text]));

-- stage `sent` now means an email (or an Upwork proposal) went out; an ATS application is application_state, never stage sent (outcome.ts no longer sets it).
-- Rows an application had moved to sent go back to where the lead really is: one_shot when a demo was built, else qualified; a reply or a sent email keeps sent.
UPDATE hunt_items h SET stage = CASE WHEN EXISTS (SELECT 1 FROM oneshot_jobs o WHERE o.hunt_id = h.id AND o.ready_at IS NOT NULL) THEN 'one_shot' ELSE 'qualified' END
 WHERE h.deleted_at IS NULL AND h.stage = 'sent' AND h.hunt_type IN ('founder', 'cold_apps') AND h.reply_status = 'none'
   AND NOT EXISTS (SELECT 1 FROM touches t WHERE t.item_id = h.id AND t.status = 'sent' AND t.channel = 'email');
