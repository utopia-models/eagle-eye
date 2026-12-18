-- Revert 0089 (UTO-19171): job-board replies stop making accounts. The backfilled accounts, people and person_id links stay (they are real people
-- who answered); only the rule and the mode column go.
drop trigger if exists job_applications_account on job_applications;
drop function if exists account_on_job_reply();
drop function if exists account_job_application(uuid, jsonb);
alter table accounts drop constraint if exists accounts_mode_check;
alter table accounts drop column if exists mode;
