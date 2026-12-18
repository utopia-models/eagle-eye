-- Video pipeline step 6 (Part of #1970): the hunt-send key (the sender identity of eagle/server/send/hunt_send.py, HUNT_SEND_TOKEN_OWNER) lacked
-- videos:write, so every POST /rest/videoSends (control/contacts/video_link.py post_log) answered 403: 3 of 3 Accounts sends were not logged.
-- keys.ts allowed() reads scopes from the row on each request, so this takes effect with no restart. Idempotent; a no-op where the key is absent.
update api_keys set scopes = scopes || '{videos:write}'
 where name = 'hunt-send' and not 'videos:write' = any(scopes)
   and workspace_id in (select id from workspaces where slug = 'owner');
