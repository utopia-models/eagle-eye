do $$ begin
  if not has_table_privilege('eagle_app', 'replies', 'DELETE') or not has_table_privilege('eagle_app', 'touches', 'DELETE') then raise exception '0098 verify: eagle_app cannot delete replies/touches'; end if;
  if (select confdeltype from pg_constraint where conname = 'replies_touch_id_fkey') <> 'n' then raise exception '0098 verify: replies.touch_id is not on delete set null'; end if;
  raise notice '0098 verify: ok';
end $$;
