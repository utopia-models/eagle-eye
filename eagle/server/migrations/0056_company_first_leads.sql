-- 12-10 COMPANY-FIRST LEADS (Travis decision 12-10, research: the fleet's lead-model audit 12-10; Part of #11917, comms #12880).
-- The company is the lead/account, keyed by web domain; people are contacts under it; each job post (hunt_item + job_posts) is an
-- opportunity linked to its company. Copy: HubSpot company-domain dedupe + auto-association by email domain
-- (knowledge.hubspot.com/records/deduplication-of-records), Salesforce converted-lead (Account/Contact/Opportunity), Bullhorn
-- ClientCorporation -> ClientContact -> JobOrder (bullhorn.github.io/rest-api-docs/entityref.html).
-- ADDITIVE ONLY (Parallel Change, the 0055 views keep working): no table, column or constraint is renamed or dropped.
-- job_posts has no company column on purpose: it links to its company through its hunt_item (item_id -> hunt_items.company_id).

-- ---- hosts that are never a company's own domain: job boards, ATS tenants, aggregators, free-mail ----
CREATE TABLE IF NOT EXISTS company_host_denylist (
  host  text PRIMARY KEY,                                  -- registrable suffix, lowercase
  kind  text NOT NULL CHECK (kind IN ('job_board', 'ats', 'freemail', 'platform'))
);
INSERT INTO company_host_denylist (host, kind) VALUES
  ('greenhouse.io','ats'),('ashbyhq.com','ats'),('lever.co','ats'),('myworkdayjobs.com','ats'),('myworkdaysite.com','ats'),
  ('oraclecloud.com','ats'),('smartrecruiters.com','ats'),('workable.com','ats'),('jazz.co','ats'),('applytojob.com','ats'),
  ('rippling.com','ats'),('rippling-ats.com','ats'),('gem.com','ats'),('breezy.hr','ats'),('recruitee.com','ats'),('teamtailor.com','ats'),
  ('bamboohr.com','ats'),('personio.de','ats'),('personio.com','ats'),('pinpointhq.com','ats'),('icims.com','ats'),('taleo.net','ats'),
  ('successfactors.com','ats'),('successfactors.eu','ats'),('ultipro.com','ats'),('paylocity.com','ats'),('paycomonline.net','ats'),
  ('adp.com','ats'),('dayforcehcm.com','ats'),('jobvite.com','ats'),('hire.lever.co','ats'),('join.com','ats'),('comeet.co','ats'),
  ('himalayas.app','job_board'),('weworkremotely.com','job_board'),('remoteok.com','job_board'),('remoteok.io','job_board'),('jobicy.com','job_board'),
  ('bayt.com','job_board'),('indeed.com','job_board'),('glassdoor.com','job_board'),('wellfound.com','job_board'),('angel.co','job_board'),
  ('ziprecruiter.com','job_board'),('monster.com','job_board'),('builtin.com','job_board'),('dice.com','job_board'),('flexjobs.com','job_board'),
  ('workatastartup.com','job_board'),('ycombinator.com','job_board'),('upwork.com','job_board'),('linkedin.com','job_board'),
  ('news.ycombinator.com','job_board'),('simplyhired.com','job_board'),('jooble.org','job_board'),('talent.com','job_board'),
  ('github.com','platform'),('notion.site','platform'),('notion.so','platform'),('google.com','platform'),('docs.google.com','platform'),
  ('forms.gle','platform'),('typeform.com','platform'),('bit.ly','platform'),('medium.com','platform'),('substack.com','platform'),
  ('twitter.com','platform'),('x.com','platform'),('facebook.com','platform'),('t.co','platform'),('carta.com','platform'),
  ('gmail.com','freemail'),('googlemail.com','freemail'),('yahoo.com','freemail'),('ymail.com','freemail'),('outlook.com','freemail'),
  ('hotmail.com','freemail'),('live.com','freemail'),('msn.com','freemail'),('icloud.com','freemail'),('me.com','freemail'),('mac.com','freemail'),
  ('aol.com','freemail'),('proton.me','freemail'),('protonmail.com','freemail'),('pm.me','freemail'),('gmx.com','freemail'),('gmx.de','freemail'),
  ('mail.com','freemail'),('zoho.com','freemail'),('yandex.com','freemail'),('yandex.ru','freemail'),('qq.com','freemail'),('163.com','freemail'),
  ('126.com','freemail'),('fastmail.com','freemail'),('hey.com','freemail'),('tutanota.com','freemail'),('rediffmail.com','freemail')
ON CONFLICT (host) DO NOTHING;

-- ---- normal forms ----
-- A web domain as a key: lowercase, no scheme, credentials, port, path, query, "www."; a subdomain maps to the registrable root
-- (careers.acme.com -> acme.com; acme.co.uk stays acme.co.uk). Returns NULL for anything that is not a dotted host.
CREATE OR REPLACE FUNCTION norm_domain(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  WITH h AS (
    SELECT regexp_replace(regexp_replace(regexp_replace(lower(btrim(coalesce(raw, ''))),
             '^[a-z][a-z0-9+.-]*://', ''),                        -- scheme
             '^[^/@]*@', ''),                                     -- user:pass@ or mailto-style local part
             '[/?#:].*$', '') AS host                             -- path, query, fragment, port
  ), p AS (
    SELECT regexp_replace(host, '^(www[0-9]*\.)+', '') AS host FROM h
  ), parts AS (
    SELECT host, string_to_array(host, '.') AS a FROM p
  )
  SELECT CASE
    WHEN host !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' THEN NULL
    WHEN cardinality(a) >= 3 AND a[cardinality(a)] ~ '^[a-z]{2}$' AND a[cardinality(a)-1] IN ('co','com','org','net','ac','gov','edu','ne','or')
      THEN array_to_string(a[cardinality(a)-2:], '.')
    WHEN cardinality(a) >= 2 THEN array_to_string(a[cardinality(a)-1:], '.')
  END FROM parts
$$;

-- A company name as a key: lowercase, ascii-ish, "(..)" and legal suffixes dropped, punctuation gone. 'QuickNode, Inc.' = 'quicknode'.
CREATE OR REPLACE FUNCTION company_name_key(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(raw, '')), '\([^)]*\)', ' ', 'g'),
             '[,.]?\s+(inc|llc|ltd|limited|corp|corporation|co|company|gmbh|plc|sa|ag|bv|pty|holdings|group)\.?(\s|$)', ' ', 'g'),
           '[^a-z0-9]+', '', 'g'), '')
$$;

-- Is this host a job board / ATS / platform / free-mail (never a company's own domain)? Matches the host or any parent.
CREATE OR REPLACE FUNCTION host_is_denied(raw text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM company_host_denylist d
                  WHERE lower(btrim(coalesce(raw, ''))) = d.host OR lower(btrim(coalesce(raw, ''))) LIKE '%.' || d.host)
$$;

-- The company's own domain from a posting/apply URL, or NULL when the URL is a board, ATS tenant or platform.
CREATE OR REPLACE FUNCTION own_domain_of_url(url text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d IS NULL OR host_is_denied(regexp_replace(lower(regexp_replace(coalesce(url,''), '^[a-z][a-z0-9+.-]*://', '')), '[/?#:].*$', ''))
                   OR host_is_denied(d) THEN NULL ELSE d END
    FROM (SELECT norm_domain(url) AS d) x
$$;

-- A target that is not a company: the anonymous Upwork client and generic placeholders. Never becomes a company row.
CREATE OR REPLACE FUNCTION company_name_is_placeholder(raw text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT company_name_key(raw) IS NULL
      OR lower(btrim(raw)) ~ '^(upwork client|confidential|stealth|stealth startup|various|unknown|n/?a|none|company|hiring company|anonymous|undisclosed|private)\y'
$$;

-- ---- companies: columns + keys ----
ALTER TABLE companies ADD COLUMN IF NOT EXISTS name_key text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS domain_source text;          -- apply_url | company_site | ats_board | name_lookup | email_domain | writer | manual
ALTER TABLE companies ADD COLUMN IF NOT EXISTS domain_checked_at timestamptz;   -- last resolver attempt (a miss is not retried every run)
UPDATE companies SET name_key = company_name_key(name) WHERE name_key IS DISTINCT FROM company_name_key(name);
CREATE INDEX IF NOT EXISTS companies_name_key_idx ON companies (workspace_id, name_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS hunt_items_company_idx ON hunt_items (company_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS people_company_idx ON people (company_id) WHERE company_id IS NOT NULL;

-- Existing domains to normal form where that cannot collide (the unique key is companies_domain_uq: workspace + lower(domain)).
UPDATE companies c SET domain = norm_domain(c.domain), domain_source = coalesce(c.domain_source, 'writer')
 WHERE c.domain IS NOT NULL AND norm_domain(c.domain) IS NOT NULL AND norm_domain(c.domain) <> c.domain
   AND NOT EXISTS (SELECT 1 FROM companies o WHERE o.workspace_id = c.workspace_id AND lower(o.domain) = norm_domain(c.domain)
                      AND o.deleted_at IS NULL AND o.id <> c.id);
UPDATE companies SET domain_source = 'writer' WHERE domain IS NOT NULL AND domain_source IS NULL;

CREATE OR REPLACE FUNCTION companies_normalize() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.domain IS NOT NULL THEN
    NEW.domain := norm_domain(NEW.domain);                  -- NULL when it is not a host: a bad domain is dropped, never stored
    IF NEW.domain IS NOT NULL AND NEW.domain_source IS NULL THEN NEW.domain_source := 'writer'; END IF;
  END IF;
  NEW.name_key := company_name_key(NEW.name);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS companies_normalize_trg ON companies;
CREATE TRIGGER companies_normalize_trg BEFORE INSERT OR UPDATE OF name, domain ON companies
  FOR EACH ROW EXECUTE FUNCTION companies_normalize();

-- ---- the one resolver every writer uses: domain first, then name; idempotent; returns NULL for a non-company target ----
-- 1. domain (explicit, else the own-domain host of `url`): find by (workspace, domain); else adopt the single name-only company
--    with this name_key and give it the domain; else insert.
-- 2. no domain: the name_key match (a company with a domain wins over a name-only twin only when it is the only match); else insert
--    a name-only company (domain NULL) that the resolver job later fills in.
-- Serialized per (workspace, key) with a transaction advisory lock so two writers never create the same company twice.
CREATE OR REPLACE FUNCTION resolve_company(ws uuid, p_name text, p_domain text DEFAULT NULL, p_url text DEFAULT NULL, p_source text DEFAULT 'writer')
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  d text := coalesce(nullif(norm_domain(p_domain), ''), own_domain_of_url(p_url));
  k text := company_name_key(p_name);
  cid uuid;
  src text := CASE WHEN p_domain IS NOT NULL AND norm_domain(p_domain) IS NOT NULL THEN p_source ELSE 'apply_url' END;
BEGIN
  IF d IS NOT NULL AND host_is_denied(d) THEN d := NULL; END IF;
  IF d IS NULL AND (k IS NULL OR company_name_is_placeholder(p_name)) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(ws::text || ':' || coalesce(d, 'n:' || k), 0));
  IF d IS NOT NULL THEN
    SELECT id INTO cid FROM companies WHERE workspace_id = ws AND lower(domain) = d AND deleted_at IS NULL;
    IF cid IS NOT NULL THEN RETURN cid; END IF;
    IF k IS NOT NULL THEN
      SELECT id INTO cid FROM companies WHERE workspace_id = ws AND name_key = k AND domain IS NULL AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1;
      IF cid IS NOT NULL THEN
        UPDATE companies SET domain = d, domain_source = src, domain_checked_at = now(), updated_at = now() WHERE id = cid;
        RETURN cid;
      END IF;
    END IF;
    INSERT INTO companies (workspace_id, name, domain, domain_source, domain_checked_at)
      VALUES (ws, coalesce(nullif(btrim(p_name), ''), d), d, src, now()) RETURNING id INTO cid;
    RETURN cid;
  END IF;
  SELECT id INTO cid FROM companies WHERE workspace_id = ws AND name_key = k AND deleted_at IS NULL
   ORDER BY (domain IS NULL) DESC, created_at LIMIT 1;
  IF cid IS NOT NULL THEN RETURN cid; END IF;
  INSERT INTO companies (workspace_id, name) VALUES (ws, btrim(p_name)) RETURNING id INTO cid;
  RETURN cid;
END $$;

-- ---- every writer resolves the company first: triggers cover API writers, pollers, intake scripts and direct SQL alike ----
-- hunt_items: a row with no company_id gets one from its target and its posting link. Never overrides an explicit company_id.
CREATE OR REPLACE FUNCTION hunt_items_company_first() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_id IS NULL THEN
    NEW.company_id := resolve_company(NEW.workspace_id, NEW.target,
                        NULLIF(NEW.details->>'domain', ''),
                        coalesce(NEW.details->>'link', NEW.details->>'url'),
                        'apply_url');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hunt_items_company_first_trg ON hunt_items;
CREATE TRIGGER hunt_items_company_first_trg BEFORE INSERT ON hunt_items
  FOR EACH ROW EXECUTE FUNCTION hunt_items_company_first();

-- people: a contact with an email and no company is attached to the company of its email domain (free-mail excluded).
CREATE OR REPLACE FUNCTION people_company_first() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d text;
BEGIN
  IF NEW.company_id IS NULL AND NEW.email IS NOT NULL THEN
    d := norm_domain(split_part(NEW.email, '@', 2));
    IF d IS NOT NULL AND NOT host_is_denied(d) THEN
      NEW.company_id := resolve_company(NEW.workspace_id, initcap(split_part(d, '.', 1)), d, NULL, 'email_domain');
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS people_company_first_trg ON people;
CREATE TRIGGER people_company_first_trg BEFORE INSERT OR UPDATE OF email, company_id ON people
  FOR EACH ROW EXECUTE FUNCTION people_company_first();

-- ---- coverage: one row per workspace, the number the daily digest and the backfill proofs read ----
CREATE OR REPLACE VIEW company_coverage WITH (security_invoker = true) AS
  SELECT w.id AS workspace_id, w.slug,
    (SELECT count(*) FROM companies c WHERE c.workspace_id = w.id AND c.deleted_at IS NULL) AS companies,
    (SELECT count(*) FROM companies c WHERE c.workspace_id = w.id AND c.deleted_at IS NULL AND c.domain IS NOT NULL) AS companies_with_domain,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL) AS hunt_items,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL AND h.company_id IS NOT NULL) AS hunt_items_linked,
    (SELECT count(*) FROM hunt_items h WHERE h.workspace_id = w.id AND h.deleted_at IS NULL AND company_name_is_placeholder(h.target)) AS hunt_items_no_company_identity,
    (SELECT count(*) FROM job_posts j WHERE j.workspace_id = w.id) AS job_posts,
    (SELECT count(*) FROM job_posts j JOIN hunt_items h ON h.id = j.item_id WHERE j.workspace_id = w.id AND h.company_id IS NOT NULL) AS job_posts_linked,
    (SELECT count(*) FROM people p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL) AS people,
    (SELECT count(*) FROM people p WHERE p.workspace_id = w.id AND p.deleted_at IS NULL AND p.company_id IS NOT NULL) AS people_linked
  FROM workspaces w;

GRANT SELECT ON company_host_denylist, company_coverage TO eagle_app;
GRANT EXECUTE ON FUNCTION norm_domain(text), company_name_key(text), host_is_denied(text), own_domain_of_url(text),
  company_name_is_placeholder(text), resolve_company(uuid, text, text, text, text) TO eagle_app;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetops') THEN GRANT SELECT ON company_host_denylist, company_coverage TO fleetops; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_eagleeye') THEN GRANT SELECT ON company_host_denylist, company_coverage TO nova_eagleeye; END IF;
END $$;
