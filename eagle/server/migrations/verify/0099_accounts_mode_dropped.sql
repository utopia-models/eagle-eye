do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'accounts' and column_name = 'mode') then raise exception '0099 verify: accounts.mode still exists'; end if;
  raise notice '0099 verify: ok';
end $$;
