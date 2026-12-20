-- Revert 0099: accounts.mode comes back, every account copilot (the export file holds the 12-20 values).
alter table accounts add column if not exists mode text not null default 'copilot';
alter table accounts drop constraint if exists accounts_mode_check, add constraint accounts_mode_check check (mode in ('autopilot', 'copilot'));
