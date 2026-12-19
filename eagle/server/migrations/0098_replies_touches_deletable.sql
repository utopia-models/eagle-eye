-- Replies and touches can be deleted (Eagle, Module 2 re-shoot 12-19: test replies lingered after their account was deleted, and neither could be removed).
-- DELETE /rest/replies/:id and /rest/touches/:id hard-delete (these tables have no deleted_at); DELETE /rest/accounts/:id?cascade=true also removes the
-- account's replies and touches. A deleted touch leaves the rows that pointed at it with a null touch (the reply, the proposal tracker row, the A/B
-- assignment keep their own history). Prior art: Twenty's destroy (hard delete) of timeline activities | copy. Verify: verify/0098. Revert: revert/0098.
SET LOCAL lock_timeout = '20s';
alter table replies drop constraint if exists replies_touch_id_fkey,
  add constraint replies_touch_id_fkey foreign key (touch_id) references touches(id) on delete set null;
alter table proposal_tracker drop constraint if exists proposal_tracker_touch_id_fkey,
  add constraint proposal_tracker_touch_id_fkey foreign key (touch_id) references touches(id) on delete set null;
alter table ab_assignments drop constraint if exists ab_assignments_first_touch_id_fkey,
  add constraint ab_assignments_first_touch_id_fkey foreign key (first_touch_id) references touches(id) on delete set null;
grant delete on replies, touches to eagle_app;
