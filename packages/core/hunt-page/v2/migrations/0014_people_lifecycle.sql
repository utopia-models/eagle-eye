-- Tyler card 11-30 ~05:00 ET, "one list, two views" (HubSpot's lifecycle-on-the-person model):
--   * PERSON carries the relationship (friend / close friend / warm prospect / client ...), the lifecycle stage
--     (roost -> engaged -> customer -> advocate), the last contact and notes. Roosts and Clients are two filtered views of
--     the one People list in Eagle Eye (lifecycle roost|engaged = Roosts, customer|advocate = Clients); there is no
--     separate Clients list.
--   * OPPORTUNITY = one paid offer to one person (offer, stage, amount). Separate from the person, many per person.
--   * ACTIVITY stays the existing ledger (events, replies, touches).
-- The roosts rows that exist today (clients like Resul / Andrey / Mohamed, network, partners) are migrated onto their person.

alter table people add column relationship text;
alter table people add column lifecycle text check (lifecycle in ('roost','engaged','customer','advocate'));
alter table people add column last_contact_at timestamptz;
alter table people add column notes text;

create table opportunities (
  id            uuid primary key default uuidv7(),
  workspace_id  uuid not null references workspaces(id),
  person_id     uuid not null references people(id),
  roost_id      uuid references roosts(id),
  offer         text not null,                 -- the paid offer: "Polymarket MM bot", "VSL intro", ...
  stage         text not null default 'open' check (stage in ('open','proposal','won','paid','lost')),
  amount_cents  bigint,
  source_key    text,                          -- idempotent import key
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (workspace_id, source_key)
);
create index opportunities_person on opportunities (workspace_id, person_id) where deleted_at is null;
create trigger opportunities_updated before update on opportunities for each row execute function touch_updated_at();
alter table opportunities enable row level security;
alter table opportunities force row level security;
create policy ws_isolation on opportunities to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on opportunities to eagleeye_owner using (true) with check (true);
grant select, insert, update on opportunities to eagle_app;

-- Migrate the current roosts onto the person. A client roost is a customer; the rest start as roosts (someone who replied).
update people p set
  lifecycle = coalesce(p.lifecycle, case when r.kind = 'client' and r.stage is distinct from 'prospect' and r.stage not like 'prospect:%' then 'customer'
                                         when r.kind in ('partner','investor') then 'engaged' else 'roost' end),
  relationship = coalesce(p.relationship, case r.kind when 'client' then 'client' when 'partner' then 'partner' when 'investor' then 'investor' else 'network' end),
  notes = coalesce(p.notes, r.notes)
from roosts r
where r.person_id = p.id and r.deleted_at is null;

-- One opportunity per client roost that has money on it (the paid offer), keyed so a re-run never doubles it.
insert into opportunities (workspace_id, person_id, roost_id, offer, stage, amount_cents, source_key)
select r.workspace_id, r.person_id, r.id,
       coalesce(nullif(split_part(coalesce(r.stage, ''), ':', 1), ''), 'Client work'),
       case when coalesce(r.paid_cents, 0) > 0 then 'paid' when coalesce(r.pending_cents, 0) > 0 then 'won' else 'open' end,
       nullif(coalesce(r.paid_cents, 0) + coalesce(r.pending_cents, 0), 0),
       'roost:' || r.id
from roosts r
where r.deleted_at is null and r.person_id is not null and r.kind = 'client'
on conflict do nothing;
