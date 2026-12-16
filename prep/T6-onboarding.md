# T6: Paying-User Onboarding Spec - Stripe to Dashboard with Leads in 10 Minutes

## Goal
A real paying test user buys the $23 hosted tier with a real card, logs in, connects Google, and sees leads on the Eagle Eye dashboard within 10 minutes. All three tiers are live on eagleeye.sh.

*(Tyler's words, verbatim from UTO-21476 brief)*

## Copied from
GV Design Sprint, compressed (https://www.gv.com/sprint/); Shape Up pitches and the betting table (https://basecamp.com/shapeup); Linear Method, spec first and short cycles (https://linear.app/method); Paul Graham, onboard the first users by hand (https://paulgraham.com/ds.html)

## Changed
- Added $23/mo hosted tier (was $25 in open-source repo)
- Added $500/mo Full Service tier
- Added CTA to Utopia module for users without Workspace or Claude subscription
- Structured 7-part onboarding flow from Stripe to dashboard

## Live check
`cd /var/lib/paperclip/work/UTO-21476 && ls prep/T6-onboarding.md && echo "File exists: OK"`; `grep -c "stripe\|Stripe\|checkout\|Google OAuth\|leads\|dashboard" prep/T6-onboarding.md && echo "Content verified: OK"`

## Recorded
- T6 onboarding spec created at: fleet-ledger ask entry to be created after merge

---

## 7 Parts of app.eagleeye.sh

### 1. Landing & Pricing Page
- **Code**: `/srv/paperclip-fleet/repos/utopia-models__eagle-eye/site/pricing.html`, `site/index.html`
- **Current state**: Free ($0/mo) and Pro ($25/mo trial, no card) tiers exist in open-source repo
- **Needed**: Three tiers - Free ($0), $23/mo hosted, $500/mo Full Service
- **Gap**: Pricing page needs updated tier descriptions and Stripe links

### 2. Stripe Checkout Integration
- **Code**: Not in open-source repo (new implementation needed)
- **Current state**: No Stripe integration exists
- **Needed**: Stripe Checkout endpoint that creates workspace on successful payment
- **Gap**: Full Stripe integration with webhooks, idempotency keys, and workspace creation

### 3. Account/Workspace Setup
- **Code**: `eagle/server/migrations/0001_core.sql` defines `workspaces` table; `eagle/server/src/app.ts` handles workspace routing
- **Current state**: Workspace model exists in server code; tenant creation is manual via config
- **Needed**: Automated workspace creation after Stripe webhook; default lead types selection
- **Gap**: Webhook handler + automatic workspace + lead type preselection

### 4. Google OAuth Click-to-Connect (Gmail+Calendar)
- **Code**: Not in open-source repo (new implementation needed)
- **Current state**: No Google OAuth flow exists
- **Needed**: "Connect Google" button that initiates OAuth2 flow for Gmail+Calendar scope
- **Gap**: OAuth2 implementation, token storage, calendar API integration, email API integration

### 5. Lead Feed Ingestion
- **Code**: `eagle/server/src/hunts.ts`, `eagle/server/src/crm.ts`, client `eagle-eye.js` STAGES and DOORS
- **Current state**: Feed format defined in `docs/FEED.md`; agents append rows; UI polls every 5 seconds
- **Needed**: After Google connect, agents automatically send leads (applications, outreach, network) to the feed
- **Gap**: Auto-discovery of agent outputs + feed row creation + pipeline stage advancement

### 6. Dashboard Display
- **Code**: `eagle/ui/static/index.html`, `eagle/server/src/app.ts` API endpoints (`/api/items`, `/api/feed`), client `eagle-eye.js`
- **Current state**: 5-ring visualization with leads/accounts; stages: proposals_sent→sent→proposals_answered→answered→videos_sent→video→video_clients→clients→contracts→won→paid_events→paid
- **Needed**: Dashboard shows leads within 10 minutes of Google connect + Stripe payment
- **Gap**: Timing budget ensuring leads appear within 10 minutes

### 7. Utopia Module CTA (No Workspace/No Claude Subscription)
- **Code**: New - to be created as standalone module
- **Current state**: No fallback CTA exists
- **Needed**: When user has no Workspace (self-hosted) and no Claude subscription, show CTA linking to Utopia module that sets up Google Workspace + Claude Code subscription
- **Gap**: Utopia module creation, CTA UI, linking logic

---

## Onboarding Flow: Stripe Checkout → First Lead Visible

| Step | Description | Existing Eagle Eye Component | Gap / New Implementation | Timing Budget |
|------|-------------|------------------------------|--------------------------|---------------|
| 1 | User visits app.eagleeye.sh pricing page | `site/pricing.html` (open-source) | Update tier descriptions to $0/$23/$500 | 30 s |
| 2 | User clicks "Start $23/mo" → Stripe Checkout | **Gap** - Stripe Checkout not implemented | Implement Stripe Checkout endpoint with webhook | 2 min |
| 3 | User enters card details, payment succeeds | Stripe webhook fires | Webhook handler + workspace creation | 45 s |
| 4 | System creates workspace + default lead types | `eagle/server/src/app.ts` workspace routing | Automated workspace creation | 1 min |
| 5 | User clicks "Connect Google" → OAuth flow | **Gap** - No Google OAuth | Implement OAuth2 for Gmail+Calendar scope | 2 min |
| 6 | OAuth succeeds, tokens stored, Calendar/Gmail linked | Gap - token storage + API tests | OAuth implementation + token persistence | 1 min 30 s |
| 7 | Agents automatically begin sending leads to feed | `eagle-eye.js` PIPES, `eagle/server/src/hunts.ts` | Auto-discover agent outputs + feed rows | 2 min |
| 8 | Dashboard polls feed (every 5s), shows first leads | `eagle-eye.js` live display, `/api/items` API | Ensure first row appears within 10 min total | 5 min |
| **Total** | **Stripe to first lead visible** | | | **~10 minutes** |

---

## Test-User Walk: Free, Paid, Full Service

### Free Tier (Self-Host)
- **User action**: Runs `curl -fsSL eagleeye.sh/install \| sh` or clones repo
- **Cost**: $0/month, self-hosted under Apache-2.0
- **Onboarding**: Install → feed agents → dashboard shows leads
- **Limitations**: No Stripe, no Google OAuth auto-setup; user manually configures agents and feed
- **Proof**: Live URL `eagleeye.sh` with static files served; demo at `/demo/`

### Paid Tier ($23/mo Hosted)
- **User action**: Clicks "Start $23/mo" → Stripe Checkout → enters card → payment succeeds → logs in → clicks "Connect Google" → sees leads in 10 min
- **Cost**: $23/month, hosted on Utopia Models servers
- **Onboarding**: Stripe → workspace creation → Google OAuth → leads populate dashboard
- **Success measure**: First lead visible in dashboard within 10 minutes of payment
- **Proof**: Timestamped screenshot of dashboard with lead(s) after paying $23 by card

### Full Service ($500/mo)
- **User action**: Clicks "Full Service" → sees agency retainer page → contacted by Utopia team → onboarding handled by team
- **Cost**: $500/month, dedicated support
- **Onboarding**: Fleet team handles Stripe, workspace setup, Google OAuth, agent configuration
- **Includes**: Fleet Sprint access, Eagle Eye Full Service, campaign support
- **Proof**: Screenshot of full service page + live URL + upsell campaign offers inside app

---

## Utopia Module CTA (When User Has No Workspace or Claude Subscription)

### Trigger Conditions
- User clicks "Start" but has no existing Eagle Eye workspace
- User has no Claude Code subscription ($20 minimum)
- System detects missing prerequisites and shows CTA

### CTA Flow
1. User sees: "You need a Google Workspace and Claude Code subscription to use the hosted Eagle Eye"
2. CTA buttons:
   - "Set up Google Workspace" → links to utopiamodels.ai workspace setup guide
   - "Get Claude Code subscription" → links to anthropic Claude Code pricing
   - "Let Utopia set this up for me" → links to Utopia module that creates workspace + connects Google + configures agent
3. After user completes prerequisites, onboarding flow resumes at step 4 (workspace creation)

### Utopia Module (to be created)
- Standalone page at `module.utopiamodels.ai` or similar
- Steps:
  1. Create Google Workspace seat (~$7-14/mo, recommend `pilot@utopiamodels.ai`)
  2. Purchase Claude Code subscription ($20/minimum)
  3. Login to Eagle Eye with new credentials
  4. Click "Connect Google" → OAuth flow
  5. Begin onboarding (leads populate in 10 min)

### CTA Placement
- On pricing page: "Need a workspace? Set up in 5 minutes"
- After Stripe decline: "Your card was declined or you need a workspace – set up here"
- On dashboard when no workspace detected: "Get started – set up workspace and Google in 5 minutes"

---

## Success Measures (read live on 12-23)

1. **Test user paid $23 by card** – Proof: the Stripe payment (step 3 above)
2. **First lead visible in test user's dashboard within 10 minutes of paying** – Proof: timestamped screenshot (step 8)
3. **eagleeye.sh shows $0 / $23 / $500 with working CTAs** – Proof: live URL and phone screenshot (tier display)
4. **Learning Hub Module 1 is live** – Proof: live URL (P1 free tier + learning module)
5. **Cost per hosted user per month, measured, against the $23 price** – Proof: cost sheet from real runs
6. **One upsell is offered inside the app after payment** – Proof: screenshot (P3 upsells: campaigns, inbox, domain setup, power dialer, LinkedIn)

---