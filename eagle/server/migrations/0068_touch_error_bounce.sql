-- Part of #2486 (accounts one record, F1 + F3; design 7.5 and 7.7).
-- F3: a touch that failed on OUR side (missing workspace token, timeout) is `error`, retried; only the provider's word is `bounced`.
-- `failed` is migrated to `error`. Legacy rows are marked details.legacy_failed and are NOT rescheduled by this migration: a
-- retry would send a follow-up that was due days ago. `error_final` = three failures, one alert per error class (send_alerts).
alter table touches drop constraint touches_status_check;
update touches set status = 'error', details = coalesce(details, '{}'::jsonb) || '{"legacy_failed": true}'::jsonb where status = 'failed';
alter table touches add constraint touches_status_check check (status in ('queued','drafted','sent','error','error_final','bounced','cancelled'));

create table send_alerts (
  class       text primary key,
  workspace_id uuid,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  count       int not null default 1,
  last_touch  uuid,
  message     text,
  cleared_at  timestamptz
);
grant select, insert, update on send_alerts to eagle_app;

-- F1: an outcome is set only when the reply's sender resolves to the item's person (or its account's person) handle.
alter table replies add column unmatched boolean not null default false;

create function reply_sender_matches(p_item uuid, p_account uuid, p_sender text) returns boolean
language sql stable security definer set search_path = public as $$
  with s as (select lower(trim(coalesce(substring(p_sender from '<([^>]+)>'), p_sender))) as a),
       pp as (
         select i.person_id as id from hunt_items i where i.id = p_item
         union select a.person_id from accounts a where a.id = p_account
         union select a.person_id from hunt_items i join accounts a on a.id = i.account_id where i.id = p_item)
  select exists (
    select 1 from people p, s
     where p.id in (select id from pp where id is not null)
       and (lower(p.email) = s.a
            or exists (select 1 from jsonb_each_text(p.handles) h where lower(h.value) = s.a)))
$$;
grant execute on function reply_sender_matches(uuid, uuid, text) to eagle_app;

create function reply_sender_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.outcome is not null and new.outcome <> 'bounce' and coalesce(btrim(new.sender), '') <> ''
     and not reply_sender_matches(new.item_id, new.account_id, new.sender) then
    new.outcome := null;
    new.unmatched := true;
  end if;
  return new;
end $$;
create trigger replies_sender_guard before insert or update of outcome, sender on replies
  for each row execute function reply_sender_guard();
