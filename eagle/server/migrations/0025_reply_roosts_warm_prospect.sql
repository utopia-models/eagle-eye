-- Relabel the roosts the reply-intake paths created as clients before 0024 (the owner 11-30: a client has a signed deal or a
-- payment on record; one reply on 11-25 had neither). 'prospect:' is the stage prefix roost_for (send/upwork_reply.py) and
-- rosterRows (src/ingest.ts) write. A roost with money or a deal stage is never touched. These labels were wrong from the
-- start, so this is a correction, not a client moving back a stage.
update roosts set kind = 'warm_prospect'
 where kind = 'client' and stage like 'prospect:%'
   and coalesce(paid_cents, 0) = 0 and coalesce(pending_cents, 0) = 0;
