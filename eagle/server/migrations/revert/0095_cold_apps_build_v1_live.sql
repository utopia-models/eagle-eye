-- Revert 0095: cold_apps build v1 back to draft.
update type_versions set status = 'draft', live_at = null where lead_source = 'cold_apps' and kind = 'build' and version = 1;
