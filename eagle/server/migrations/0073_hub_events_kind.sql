-- Accounts one-record Task 15 (Part of #2486, design 7.4 row 'Module and page views'): the module and learn-hub beacon writes
-- hub_events too. One shared snippet (sites beacon/beacon.js) on every <name>.utopiamodels.ai module page and the learn hub posts
-- {e: view|copy|click, s, module, block, path, sid} to POST /api/e. `kind` is what the relay writes on the person's timeline:
-- module_view | hub_view | hub_copy (relayed) and module_copy | module_click | hub_click (stored, not relayed). `meta.unsigned = true`
-- marks a row that arrived with a raw person id (the learn hub's old ?s=<id> links): kept, never a stage signal.
alter table hub_events drop constraint if exists hub_events_e_check;
alter table hub_events add constraint hub_events_e_check check (e in ('copy', 'view', 'click'));
alter table hub_events add column kind text not null default 'hub_copy';
alter table hub_events add column meta jsonb not null default '{}'::jsonb;
update hub_events set meta = '{"unsigned": true}'::jsonb;   -- every row so far came from a raw ?s=<id> link
alter table hub_events add constraint hub_events_kind_check
  check (kind in ('module_view', 'hub_view', 'hub_copy', 'module_copy', 'module_click', 'hub_click'));
create index hub_events_kind_at on hub_events (at, id);
-- the relay reads hub_events with the SELECT-only role it reads video_views with
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'nova_eagleeye') then grant select on hub_events to nova_eagleeye; end if;
end $$;
