do $$ begin
  if to_regclass('account_interviews') is null then raise exception '0096 verify: account_interviews is missing'; end if;
  raise notice '0096 verify: ok';
end $$;
