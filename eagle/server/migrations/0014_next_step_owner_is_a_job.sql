-- G16 (knowledge#19614): a next step is owned by a job, never a person.
update next_steps set owner = 'client-ops' where lower(owner) = 'owner';
