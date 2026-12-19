# Tenant write API (fleet#6125; a tenant is any workspace seeded from config)

There is ONE Eagle Eye UI, at `https://app.eagleeye.sh/` (behind Cloudflare Access). Who you are decides the tenant: a tenant member (their email is in `workspace_members`, set by `npm run seed`) sees only
their own workspace; the owner sees theirs and switches tenant with the select in the top bar (`?tenant=<slug>`). There is no per-person page and no second UI:
rows written here appear in the same Hunts and Accounts views, through the same `/api/feed` and `/api/accounts`.
Per-tenant settings (roles, boards, locations, clearance/citizenship filters, resume versions, campaign) are `eagle/server/tenants/<slug>.json`; a tenant is
any workspace whose config lists `roles`. Data: Eagle Eye Postgres, workspace `<slug>` (hunt types `job_post`, `hiring_manager`, `application`).

## Token (one per agent, minted on Ra)
    cd eagle/server && node_modules/.bin/tsx src/keys-cli.ts mint milli --workspace <slug> --scopes applicationEvents:write,leads:write --ttl 7776000
The token prints once on stdout: store it with `infisical-set.sh` (project fleet-infra, key `EAGLE_<SLUG>_TOKEN`).

Scopes are `<object>:read` / `<object>:write` (write includes read; `*` = all). `leads:write` is what `POST /api/v2/leads/import` needs, and it also reads
`GET /rest/leads` and `GET /api/v2/leads`; `applicationEvents:write` is only for `POST /rest/applicationEvents` below. Every `/rest/<object>` takes `<object>:read|write`:
`people`, `accounts`, `replies`, `touches`, `nextSteps`, `deals`, `accountInterviews` (an interview and its prep on an account; the account page shows it as Prep). Revoke: `tsx src/keys-cli.ts revoke <key id>`
(the id is printed by mint as `minted key <id>`). On a self-host run both inside the container (`docker compose exec eagle node_modules/.bin/tsx src/keys-cli.ts ...`);
there `--workspace` defaults to your own workspace.

## Import leads (any source: an agent, a script, a CSV export)
`POST /api/v2/leads/import` with `Authorization: Bearer <token>` (scope `leads:write`). Body: a JSON array, `{"leads": [...]}`, or a CSV with a header row; at most 1,000 rows.

    curl -sS -X POST http://localhost:8798/api/v2/leads/import -H "Authorization: Bearer $EAGLE_TOKEN" -H "content-type: application/json" \
      -d '[{"source":"himalayas","external_id":"acme-senior-engineer","company":"Acme","title":"Senior Engineer","url":"https://himalayas.app/companies/acme/jobs/senior-engineer",
            "posted_at":"2026-12-18T09:00:00Z","location":"Remote","description":"optional post text"}]'

Required: `source`, `external_id`, `company` (`source` + `external_id` is the key: the same rows posted again change nothing). Optional: `title`, `url`, `posted_at`, `location`,
`description`, `domain`, `fit` (0-100), `notes`, `contact_name`, `contact_email`, `contact_title`, `stage` (`new` default, `qualified`, `one_shot`, `sent`, `replied`, `passed`).
Response: `{"received","created","updated","unchanged","failed","rows":[{"index","status","id"|"error"}]}`; a bad row is reported and skipped, the rest land.
One lead per company: a post at a company that already has a lead joins that lead as another role (same `id` in the response).

## Post an event
`POST https://app.eagleeye.sh/rest/applicationEvents` (Access service token headers + `Authorization: Bearer <EAGLE_<SLUG>_TOKEN>`);
body is one object or an array of at most 200. Same `key` + same `event` replaces that step (idempotent); a new `event` appends to the timeline.

    {"kind":"application",              // application (default) | job | manager
     "key":"acme-solutions-architect",   // optional natural key; default company+role slug
     "company":"Acme","role":"Solutions Architect","track":"solutions architect",   // track: systems engineering | business analyst | solutions architect | salesforce admin
     "event":"emailed",                  // found | applied | emailed | replied | screen | technical | offer | rejected
     "method":"bot",                     // bot | cursor (how the application was submitted)   "emailArm":"A",   // cold-email A/B arm
     "at":"2026-11-29T20:00:00Z","note":"optional",
     "jobUrl":"https://...","jobId":"greenhouse:acme:123","board":"LinkedIn","location":"Remote","salary":"$140k",
     "jobDescription":"optional text, scanned only",
     "resumeVersion":"the tenant - Solutions Architect v3","resumeFileId":"<Drive file id from folder 1G8Pun9QyMZzbErvaQDBUaXFiol-3b1xc>",
     "hiringManager":{"name":"Jane Roe","title":"VP Eng","email":"jane@acme.com","emailStatus":"verified","verifiedBy":"MX + SMTP probe"},   // emailStatus: guessed | verified | bounced
     "coldEmail":{"subject":"...","body":"...","sentAt":"2026-11-29T20:00:00Z","messageId":"..."},
     "vslSent":false,"vslUrl":null}

`kind:"job"` and `kind:"manager"` fill the Hunts list (a job's `board` must be one of the tenant's boards: the `boards` list in tenants/<slug>.json; guest: Ashby, Greenhouse, Lever, Workable, LinkedIn, Indeed, Glassdoor, Google Jobs, ZipRecruiter, Workday, SimplifyJobs, Handshake). On a `kind:"job"` row `method` is the apply route: `cursor` = a portal the apply bot cannot do (Workday, iCIMS, Taleo, Oracle, SuccessFactors ...; the cursor fallback must), `bot` = Greenhouse / Lever / Ashby / Workable. Shown as the chip `apply via`. Each application is a one-shot row; its timeline is applied, emailed, replied, screen, technical (offer / rejected join when reached). Response: `{"data":{"applicationEvents":[{"id","key","status","stage"}]}}`.

A job or note matching the tenant filters (clearance, US citizenship) or an on-site location outside the tenant list is refused with 422 and never shown; `track` must be one of the tenant roles.
Delete a row: `DELETE /rest/leads/<id>`. Fields not sent keep their value; only the field names above are stored.

## Replies by email (or any channel)
An email reply is stored with its real channel. Two ways:
- **Connect Google** (Settings): the server reads the connected mailbox every 5 minutes and files each reply from a person in the workspace under
  their lead or account (thread first, then the sender address). Nothing to post.
- **Post it yourself**: `POST /rest/replies` (token scope `replies:write`) with `{"accountId":"<id>","channel":"email","body":"...","receivedAt":"2026-12-19T18:00:00Z",
  "providerId":"<the Message-ID>","sender":"jane@acme.com","subject":"Re: ..."}`; use `itemId` instead of `accountId` for a lead (the reply moves it to Accounts).
  Make the person and account first with `POST /rest/people?upsert=true` (`people:write`) and `POST /rest/accounts?upsert=true` (`accounts:write`).
  The same `providerId` on the same channel is stored once.

## LinkedIn contacts (the Accounts tab)
`POST /rest/linkedinContacts` (same token), one object or an array of at most 200:

    {"name":"Jane Roe","headline":"Technical Recruiter at Acme","company":"Acme","linkedinUrl":"https://www.linkedin.com/in/janeroe","email":null,
     "relation":"recruiter",            // connection | recruiter | hiring_manager
     "message":{"id":"<LinkedIn message id>","at":"2026-11-29T20:00:00Z","body":"...","direction":"in","channel":"linkedin"}}   // optional; in = they wrote, out = Guest wrote; channel linkedin (default) | email

Same `linkedinUrl` = same person. A contact becomes a network account; an inbound message is a reply, so the person shows in Accounts with the next step (Reply within 5 min).
