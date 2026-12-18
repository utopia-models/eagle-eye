-- Part of #2486 (accounts one record, Task 4 defect D1 + D3). The corrected reply-sender check. 0068's guard (dropped in 0069) nulled real
-- replies: false negatives on `real+tag@example.com`, display-name-only senders and items with no person_id (32,030 of 32,051 live hunt_items).
-- This migration creates the functions only; the trigger itself returns in the next migration, after the probes pass on live in a rolled-back transaction.
--
-- A reply keeps its outcome unless (a) its sender is positively an own/fleet identity, or (b) the item has a known person and the sender matches
-- none of: the person's email, a `handles` value, the `to` address of an email touch on the item (all with the +tag stripped and display names parsed).
-- An item with no person fails open: outcome kept. A sender with no address in it (a bare display name) cannot be judged and fails open too.
-- D3: 0068's header says `error_final` is "three failures"; the code and tests make the FOURTH failure final (the first send plus retries at
-- 5 minutes, 1 hour, 6 hours, RETRY_DELAYS_S), so the alert fires after the fourth failure. 0068's SQL is unchanged; this comment corrects it.
--
-- own_identities is the one place the SQL reads own identity from. It mirrors inbound/crm/own_identity.py: OWN_DOMAINS (every address at those
-- domains) plus the registry emails outside them (own_identity.load().emails: a short list of own addresses outside those domains; the real values are loaded per deployment).
-- eagle/server/test/reply_sender_guard_v2_0070.test.ts compares this table with own_identity.load() when EAGLE_CHECK_OWN_IDENTITY_DRIFT is set, so drift fails a test (the public tree seeds placeholders only).
create table own_identities (
  kind  text not null check (kind in ('domain','email')),
  value text not null,
  primary key (kind, value)
);
insert into own_identities (kind, value) values
  ('domain','example.net'),
  ('email','agent@example.org');
grant select on own_identities to eagle_app;

drop function reply_sender_matches(uuid, uuid, text);

-- lower-case address with display name parsed and the +tag stripped; a text with no address comes back lower-cased as is
create function norm_addr(t text) returns text
language sql immutable as $$
  select regexp_replace(lower(btrim(coalesce(substring(t from '<([^>]+)>'), substring(t from '[^\s<>",;]+@[^\s<>",;]+'), t))), '\+[^@]*@', '@')
$$;
grant execute on function norm_addr(text) to eagle_app;

create function is_own_address(a text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from own_identities o
                  where (o.kind = 'email' and o.value = norm_addr(a)) or (o.kind = 'domain' and o.value = split_part(norm_addr(a), '@', 2)))
$$;
grant execute on function is_own_address(text) to eagle_app;

-- true = the reply may keep its outcome
create function reply_sender_ok(p_item uuid, p_account uuid, p_sender text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a text := norm_addr(p_sender); ids uuid[];
begin
  if position('@' in a) = 0 then return true; end if;
  if is_own_address(a) then return false; end if;
  select array_agg(distinct x) into ids from (
    select i.person_id x from hunt_items i where i.id = p_item
    union select ac.person_id from accounts ac where ac.id = p_account
    union select ac.person_id from hunt_items i join accounts ac on ac.id = i.account_id where i.id = p_item) q
   where x is not null and exists (select 1 from people p where p.id = x);
  if ids is null then return true; end if;
  return exists (select 1 from people p where p.id = any(ids)
                  and (norm_addr(p.email) = a or exists (select 1 from jsonb_each_text(p.handles) h where norm_addr(h.value) = a)))
      or exists (select 1 from touches t, regexp_split_to_table(coalesce(t.details->>'to', ''), '[,;]') as r(addr)
                  where t.item_id = p_item and t.channel = 'email' and norm_addr(r.addr) = a);
end $$;
grant execute on function reply_sender_ok(uuid, uuid, text) to eagle_app;

create or replace function reply_sender_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.outcome is not null and new.outcome <> 'bounce' and coalesce(btrim(new.sender), '') <> ''
     and not reply_sender_ok(new.item_id, new.account_id, new.sender) then
    new.outcome := null;
    new.unmatched := true;
  elsif new.outcome is not null then
    new.unmatched := false;      -- a valid update that restores an outcome clears the flag
  end if;
  return new;
end $$;
