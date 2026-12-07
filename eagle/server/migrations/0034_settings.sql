-- Eagle Eye settings (fleet#2022 step 28, the owner 12-01 ~19:50 ET "One switch in Eagle Eye"): one row per switch, kept in the one Postgres, never a file.
-- First key: `auto_claim` {"on": bool, "on_at": iso, "by": text}. Read by the Eagle Eye pages (via take_api) and by oneshot/upwork/auto_claim.py; written by the page's switch.
create table if not exists settings (
  key         text primary key,
  value       jsonb not null default '{}',
  updated_by  text,
  updated_at  timestamptz not null default now()
);
insert into settings (key, value, updated_by) values ('auto_claim', '{"on": false}', 'migration') on conflict (key) do nothing;

do $$ declare w text; wr text[] := '{}'; begin
  foreach w in array array['upwork','architect','eagle','vsl'] loop
    if exists (select 1 from pg_roles where rolname = w) then wr := wr || w; end if;
  end loop;
  alter table settings enable row level security;
  alter table settings force row level security;
  create policy owner_all on settings to eagleeye_owner using (true) with check (true);
  grant select on settings to eagle_app;
  create policy read_all on settings for select to eagle_app using (true);
  if array_length(wr, 1) > 0 then
    execute format('create policy writers on settings to %s using (true) with check (true)', array_to_string(wr, ','));
    execute format('grant select, insert, update, delete on settings to %s', array_to_string(wr, ','));
  end if;
end $$;
