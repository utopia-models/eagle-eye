-- Revert 0098: replies and touches go back to undeletable; the touch foreign keys go back to no action.
revoke delete on replies, touches from eagle_app;
alter table replies drop constraint if exists replies_touch_id_fkey, add constraint replies_touch_id_fkey foreign key (touch_id) references touches(id);
alter table proposal_tracker drop constraint if exists proposal_tracker_touch_id_fkey, add constraint proposal_tracker_touch_id_fkey foreign key (touch_id) references touches(id);
alter table ab_assignments drop constraint if exists ab_assignments_first_touch_id_fkey, add constraint ab_assignments_first_touch_id_fkey foreign key (first_touch_id) references touches(id);
