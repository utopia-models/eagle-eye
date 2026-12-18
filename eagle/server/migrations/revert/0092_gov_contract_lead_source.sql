-- Revert 0092 (UTO-19730): the Contracts lead source leaves (its rows soft-deleted first; the type row and its version go).
update leads set deleted_at = now() where lead_source = 'gov_contract' and deleted_at is null;
update lead_sources set deleted_at = now() where key = 'gov_contract';
