-- UTO-10776 (the owner 12-08 23:45/23:50: "example.com is more than enough", no video gates): a FOUNDER one-shot is Sent once one of its prepared touches went
-- (touches.status = 'sent': an email, or a LinkedIn desk order), and Ready once its sequence is prepared (a queued prepared touch), with or without a video.
-- Before: only oneshot_sends (written by the Upwork sender) said sent, and only a video version said ready, so every founder row sat Building and the stale sweep
-- stopped it as "stale: never built". Same columns as 0046, so create or replace is enough. Idempotent.
create or replace view oneshot_review_view with (security_invoker = true) as
select j.slug, j.workspace_id, j.kind, j.hunt_id, j.job_key, j.posted_at,
  case
    when j.stopped_at is not null then 'stopped'
    when exists (select 1 from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent') then 'sent'
    when j.kind = 'founder' and exists (select 1 from touches t where t.item_id = j.hunt_id and t.status = 'sent' and t.details->>'prepared' = 'true') then 'sent'
    when lv.n is not null and lv.rendered_at is not null
         and not exists (select 1 from oneshot_fact_checks f where f.job_slug = j.slug and f.version_n = lv.n and not f.pass)
         and not coalesce((select r.action = 'iterate' and r.at > lv.rendered_at from oneshot_reviews r where r.job_slug = j.slug order by r.at desc limit 1), false) then 'ready'
    when lv.n is null and j.ready_at is not null and j.doc->>'state' = 'ready'
         and coalesce(j.doc->>'letter', '') <> '' and coalesce(j.doc->>'demo_url', '') <> '' then 'ready'
    when j.kind = 'founder' and exists (select 1 from touches t where t.item_id = j.hunt_id and t.status = 'queued' and t.details->>'prepared' = 'true') then 'ready'
    when lv.n is not null or exists (select 1 from oneshot_stages g where g.job_slug = j.slug) then 'building'
    else 'found'
  end as status,
  case when lv.n is not null then lv.rendered_at else j.ready_at end as ready_at,
  lv.n as latest_version_n,
  coalesce(lv.variant_id, j.variant_id) as latest_variant_id,
  (select count(*) from oneshot_versions v where v.job_slug = j.slug)::int as versions,
  coalesce((select max(s.at) from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent'),
           case when j.kind = 'founder' then (select max(t.sent_at) from touches t where t.item_id = j.hunt_id and t.status = 'sent' and t.details->>'prepared' = 'true') end) as sent_at,
  j.stopped_at, j.stop_reason
from oneshot_jobs j
left join lateral (select v.* from oneshot_versions v where v.job_slug = j.slug order by v.n desc limit 1) lv on true;
