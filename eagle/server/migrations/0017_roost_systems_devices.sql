-- A roost (client) builds SYSTEMS (ask 5126), and the devices that run them sit on the tailnet.
--   roost_systems : one row per system built for a roost (name, status)
--   roost_devices : a tailnet device, owned by a roost, optionally attached to one of its systems. Registered from tailnet device
--                   events (POST /rest/roostDevices?upsert=true keyed by the tailnet node id).
create table roost_systems (
  id            uuid primary key default uuidv7(),
  workspace_id  uuid not null references workspaces(id),
  roost_id      uuid not null references roosts(id),
  key           text not null check (key ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  name          text not null,
  status        text not null default 'planned' check (status in ('planned', 'building', 'live', 'retired')),
  description   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (workspace_id, roost_id, key)
);
create trigger roost_systems_updated before update on roost_systems for each row execute function touch_updated_at();

create table roost_devices (
  id               uuid primary key default uuidv7(),
  workspace_id     uuid not null references workspaces(id),
  roost_id         uuid not null references roosts(id),
  system_id        uuid references roost_systems(id),
  tailnet_node_id  text not null,
  hostname         text not null,
  tailnet_ip       text,
  os               text,
  status           text not null default 'pending' check (status in ('pending', 'online', 'offline', 'removed')),
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create unique index roost_devices_node on roost_devices (workspace_id, tailnet_node_id) where deleted_at is null;
create trigger roost_devices_updated before update on roost_devices for each row execute function touch_updated_at();

do $$ declare t text; begin
  foreach t in array array['roost_systems', 'roost_devices'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy ws_isolation on %I to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)$p$, t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    execute format('grant select, insert, update on %I to eagle_app', t);
  end loop;
end $$;
