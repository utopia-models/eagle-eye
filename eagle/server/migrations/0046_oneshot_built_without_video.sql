-- fleet#11797 A1 (the owner 12-08: "All videos are supplemental"): a built text + demo package is READY with or without a video.
-- The job record (doc) says state ready, t.ready stamped (oneshot/upwork/pipeline._gates_stage), a text proposal (doc.letter) and a demo_url; engine/store.py
-- writes t.ready to oneshot_jobs.ready_at. A video version still makes a job ready as before; a failing fact check or a newer iterate still holds a video version.
-- Same columns as 0030, so create or replace is enough. Idempotent.
create or replace view oneshot_review_view with (security_invoker = true) as
select j.slug, j.workspace_id, j.kind, j.hunt_id, j.job_key, j.posted_at,
  case
    when j.stopped_at is not null then 'stopped'
    when exists (select 1 from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent') then 'sent'
    when lv.n is not null and lv.rendered_at is not null
         and not exists (select 1 from oneshot_fact_checks f where f.job_slug = j.slug and f.version_n = lv.n and not f.pass)
         and not coalesce((select r.action = 'iterate' and r.at > lv.rendered_at from oneshot_reviews r where r.job_slug = j.slug order by r.at desc limit 1), false) then 'ready'
    when lv.n is null and j.ready_at is not null and j.doc->>'state' = 'ready'
         and coalesce(j.doc->>'letter', '') <> '' and coalesce(j.doc->>'demo_url', '') <> '' then 'ready'
    when lv.n is not null or exists (select 1 from oneshot_stages g where g.job_slug = j.slug) then 'building'
    else 'found'
  end as status,
  case when lv.n is not null then lv.rendered_at else j.ready_at end as ready_at,
  lv.n as latest_version_n,
  coalesce(lv.variant_id, j.variant_id) as latest_variant_id,
  (select count(*) from oneshot_versions v where v.job_slug = j.slug)::int as versions,
  (select max(s.at) from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent') as sent_at,
  j.stopped_at, j.stop_reason
from oneshot_jobs j
left join lateral (select v.* from oneshot_versions v where v.job_slug = j.slug order by v.n desc limit 1) lv on true;
