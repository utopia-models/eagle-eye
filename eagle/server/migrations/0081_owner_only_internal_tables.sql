-- FIX-FORWARD for 0080 (live 12-12 10:11 ET: /api/v2/leads for the owner workspace failed "permission denied for table oneshot_sends"): the product API reads these
-- internal tables through views (oneshot_review_view, v2 rows) even though no SQL string in src names them. They hold the owner workspace's own one-shot machinery,
-- so the tenant role gets them back with a policy that matches ONLY the owner workspace (eagle_owner_ws()); every other workspace reads 0 rows.
-- Rollback: drop policy owner_ws_only on each; revoke select from eagle_app.
do $$ declare t text; begin
  foreach t in array array['oneshot_fact_checks','oneshot_queue','oneshot_reviews','oneshot_sends','variant_assignments','variant_choices','variant_feedback',
    'variant_research','variant_versions','settings','lessons','own_identities','proposal_tracker_unmatched'] loop
    execute format('grant select on %I to eagle_app', t);
    execute format('drop policy if exists owner_ws_only on %I', t);
    execute format('create policy owner_ws_only on %I for select to eagle_app using (eagle_owner_ws() = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)', t);
  end loop;
end $$;
