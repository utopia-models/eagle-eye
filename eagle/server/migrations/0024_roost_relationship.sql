-- Roost relationship labels (the owner 11-30, cards 16:25 and ~18:00 ET; retired fleet mail thread roosts-terms 29147/29180).
-- A roost is a PERSON; its kind is the relationship: client, warm_prospect, friend, close_friend, owner (partner, network,
-- investor kept for the rows that use them). A CLIENT has a signed deal or a payment on record (an Upwork contract, an invoice,
-- paid_cents > 0). Someone who only replied is a warm_prospect: the reply-intake paths (send/upwork_reply.py,
-- send/upwork_rooms.py, src/ingest.ts) write warm_prospect, and only a signed deal makes a client.
alter table roosts drop constraint if exists roosts_kind_check;
alter table roosts add constraint roosts_kind_check
  check (kind in ('client','warm_prospect','friend','close_friend','owner','partner','network','investor'));
