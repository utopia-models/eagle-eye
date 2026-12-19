-- Revert 0097: drop the connected Google mailboxes (the sealed refresh tokens go with them; revoke at Google first with DELETE /api/settings/google).
drop table if exists google_connections;
