-- UTO-12689: `replies` is the one store of every inbound reply to a founder, lead or account send (full body, lead = item_id, company via the lead).
-- Adds the class (hiring | project-need | not-interested | ooo | other, set by eagle/replywatch/replies_store.py) and the sender/subject/source of the message.
alter table replies
  add column if not exists reply_class text check (reply_class in ('hiring','project-need','not-interested','ooo','other')),
  add column if not exists classified_at timestamptz,
  add column if not exists sender text,
  add column if not exists subject text,
  add column if not exists source text;
create index if not exists replies_unclassified_idx on replies (received_at) where reply_class is null;
