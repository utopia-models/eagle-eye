do $$ begin
  if pg_get_viewdef('company_coverage'::regclass) like '%sent_ref%' then raise exception '0101 verify: view still counts sent_ref'; end if;
  raise notice '0101 verify: ok';
end $$;
