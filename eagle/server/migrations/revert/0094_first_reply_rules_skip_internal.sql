-- Revert 0094 (UTO-20014): put the unguarded bodies back under their names.
drop function if exists connect_item(uuid, text, timestamptz, jsonb);
drop function if exists account_job_application(uuid, jsonb);
alter function connect_item_unguarded(uuid, text, timestamptz, jsonb) rename to connect_item;
alter function account_job_application_unguarded(uuid, jsonb) rename to account_job_application;
drop function if exists lead_is_internal(uuid);
drop function if exists text_is_internal(text);
