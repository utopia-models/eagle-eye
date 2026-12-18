-- 12-10: job_leads.py runs as role upwork and makes each lead through resolve_company(), which reads company_host_denylist (host_is_denied). Without SELECT the call fails
-- with "permission denied for table company_host_denylist". Read only; the denylist is a fixed table (migration 0056).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'upwork') THEN
    GRANT SELECT ON company_host_denylist TO upwork;
    GRANT EXECUTE ON FUNCTION norm_domain(text), company_name_key(text), host_is_denied(text), own_domain_of_url(text), company_name_is_placeholder(text) TO upwork;
  END IF;
END $$;
