-- Revert 0100: the counting role loses its read policies on job_applications and deal_events.
drop policy if exists upwork_read on job_applications;
drop policy if exists upwork_read on deal_events;
