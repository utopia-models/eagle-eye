-- One relationship vocabulary across Twenty, Eagle Eye and the board (fleet#10610, CRM audit fleet#10273, 12-04).
-- The roost label set is Locked on ROOSTS fleet#2486 (L-02, "Do not change: the label set: client, warm prospect, friend,
-- close friend, owner"), and the owner 12-04 ~02:05 ET: "as soon as someone replies, so even warm prospects, they get put into
-- roost". 0027 had folded warm_prospect into 'prospect' and friend into close_friend; Twenty now stores WARM_PROSPECT and
-- FRIEND (inbound/crm/relationship.py), so Eagle keeps the same words:
--   * 'prospect' rows become 'warm_prospect' (every one replied);
--   * 'friend' is its own relationship again (board label `friend`), never collapsed into close_friend;
--   * writers still on the old word (upwork_reply.py, upwork_rooms.py, connect_roost from 0041) keep working: the
--     normalize trigger stores 'prospect' as 'warm_prospect'.
-- Rollback: drop trigger roosts_kind_normalize on roosts; then re-run 0027's two updates, constraint and function.
alter table roosts drop constraint if exists roosts_kind_check;
create or replace function roosts_kind_normalize() returns trigger language plpgsql as $$
begin if new.kind = 'prospect' then new.kind := 'warm_prospect'; end if; return new; end $$;
update roosts set kind = 'warm_prospect' where kind = 'prospect';
alter table roosts add constraint roosts_kind_check
  check (kind in ('client','owner','close_friend','friend','warm_prospect','investor','candidate','network','partner'));
