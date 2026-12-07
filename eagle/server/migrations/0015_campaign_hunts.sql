-- FLEET v2 CAMPAIGNS (utopia-models/knowledge#19850): one hunt per copied-model campaign, each with its own send,
-- reply and call counts (GET /api/campaigns). Campaign 1 is the existing `upwork` hunt. The campaign list, its copy
-- version and kill-rule state live in outbound/campaigns/campaigns.yaml, never here.
--   * touches.channel gains 'web': a published page or post (blog, launch page) is a one-to-many send.
alter table touches drop constraint touches_channel_check;
alter table touches add constraint touches_channel_check check (channel in ('email','linkedin','upwork','x','sms','call','ats','web'));
--> statement-breakpoint
-- seeded by `npm run seed` from the private config (src/seed.ts), not here.
select 1;
