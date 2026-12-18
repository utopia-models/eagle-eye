-- fleet-fi623 / UTO-19730 (the owner 12-14: "contract hunting ... government contracts"): the Contracts lead source. One row per SAM.gov notice
-- (eagle/leads/contracts/sam.py, natural key sam:<notice id>), its fields in leads.details (agency, office, NAICS, set-aside, due, POCs, profile).
-- No extension table and no video kind yet (a bid gets a capability statement, not a VSL). Prior art: HigherGov / GovWin IQ opportunity rows.
-- Plan: audit/plans/2026-12-14-eagle-eye-contracts.md. Verify: verify/0092. Revert: revert/0092.
alter table type_versions drop constraint if exists type_versions_lead_source_check;
alter table type_versions add constraint type_versions_lead_source_check check (lead_source = any (array['upwork', 'founder', 'cold_apps', 'investor', 'gov_contract']));
insert into type_versions (lead_source, kind, version, status, spec_path, changelog, created_by)
values ('gov_contract', 'build', 0, 'legacy', 'audit/plans/2026-12-14-eagle-eye-contracts.md', 'SAM.gov notices read into Eagle Eye; no bid package built yet', 'travis')
on conflict do nothing;
-- the type row, for every workspace that holds the owner's hunt types (owner + dryrun: the ones with investor)
insert into lead_sources (workspace_id, key, label, icon, version, extension_table, fields_schema, account_rules)
select t.workspace_id, 'gov_contract', 'Contracts', 'job', '0.1.0', null, '{}'::jsonb,
       '{"fit": "open federal notices (solicitation, combined, presolicitation, sources sought) in a saved NAICS profile, due in the future", "kind": "client", "roost_when": {"reply_status": "won"}}'::jsonb
  from lead_sources t where t.key = 'investor' and t.deleted_at is null
on conflict (workspace_id, key) do update set label = excluded.label, deleted_at = null;
