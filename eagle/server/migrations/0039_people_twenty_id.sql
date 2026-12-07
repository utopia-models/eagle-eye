-- Twenty is the one person record (the owner card 12-03, fleet#10231). A roost's person points at its Twenty Person by id;
-- eagle/people/roost_kind_sync.py fills it (and kind, title, email) every 15 minutes. Nothing else writes these.
-- Rollback: drop index people_twenty_id_uq; alter table people drop column twenty_id;
alter table people add column if not exists twenty_id text;
create unique index if not exists people_twenty_id_uq on people (workspace_id, twenty_id) where twenty_id is not null and deleted_at is null;
