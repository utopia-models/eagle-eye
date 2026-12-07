-- G16a: a next step is owned by a job, never a person. 0014 rewrote the rows that existed then; this keeps any writer
-- (the generic REST route included) from putting 'owner' back, and sweeps rows written since.
create or replace function next_steps_job_owner() returns trigger language plpgsql as $$
begin
  if lower(new.owner) = 'owner' then new.owner := 'client-ops'; end if;
  return new;
end $$;
drop trigger if exists next_steps_job_owner on next_steps;
create trigger next_steps_job_owner before insert or update of owner on next_steps
  for each row execute function next_steps_job_owner();
update next_steps set owner = 'client-ops' where lower(owner) = 'owner';
