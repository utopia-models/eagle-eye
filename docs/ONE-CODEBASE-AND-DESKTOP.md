# Eagle Eye: one codebase, the tech stack, and the desktop app (UTO-10228)

Decisions this answers (Tyler 12-07): one codebase; research to upgrade the stack; a desktop app wanted, preferred over a web app, for any user eventually;
**web only first** (20:57); Osman and Tyler are the only users now. Sign-in is Better Auth (23:19). Osman owns his `osman` workspace (fleet#11620).

## 1. Where the stack is today
| Layer | Now | Verdict |
|---|---|---|
| Server | Hono + Node (`eagle/server`), Postgres 16 with RLS per workspace, drizzle migrations, pg-boss | Keep. RLS tenancy is what lets Osman be OWNER of one workspace and 403 on Tyler's. |
| UI | Static HTML + vanilla JS (`eagle-eye.js`, `campaigns.html`) and the Python-served `eagle/ui` | Replace with one typed client app (below). |
| Auth | Cloudflare Access email header, bearer tokens for agents | Add Better Auth sessions beside them (this PR); Access stays at the edge. |

## 2. One frontend for web and native: options
| Option | Web | Desktop | Mobile | One codebase | Cost |
|---|---|---|---|---|---|
| **Expo + React Native Web** (Expo Router, `react-native-web`) | yes, real SPA/SSR export | via Tauri/Electron shell around the web build, or `react-native-windows`/`macos` | yes (iOS, Android) | yes, ~90% shared | needs RN-compatible UI kit; dense tables are the weak spot |
| **Vite + React + Tauri 2** | yes | yes (Tauri 2: Win/macOS/Linux, ~10 MB, system webview) | Tauri 2 mobile is young | yes for web+desktop | no native-mobile feel; mobile is a PWA |
| Next.js + Electron | yes | yes (heavy, ~150 MB) | no | web+desktop | heavier, SSR not needed behind login |
| Flutter | yes (canvas, poor SEO/a11y) | yes | yes | yes | new language, throws away the TS API types |
| Capacitor/PWA only | yes | install-as-app | yes | yes | not a real desktop app: no tray, no global hotkey |

**Recommendation: Vite + React + TypeScript SPA, wrapped by Tauri 2 for desktop; mobile stays a PWA until a user needs the stores.**
Why: Eagle Eye's screens are dense tables (Leads, Accounts, Clients), which are web-native; the API is already Hono, so `hono/client` gives end-to-end types
for free; Tauri gives the desktop app Tyler prefers with one build of the same SPA. Expo/RN Web is the pick only if native phone apps become the first priority
(Tyler said web only, so it is not). Revisit when a third user asks for the phone.
Order: (1) web SPA on the Hono API, session via Better Auth cookie; (2) Tauri shell; (3) the same SPA in Tauri's webview for any user.

## 3. Stack upgrades (what the research says to do, in order)
1. Better Auth for sign-in (done here). Keep the Access header path until the SPA owns login, then drop it for the owner host.
2. `hono/client` + zod schemas shared with the SPA (zod 4 is already in the server).
3. TanStack Query for data, TanStack Table for the dense lists; Tailwind v4 for styling.
4. Playwright visual gate (`design/ui-gate.json` already exists) on the SPA.
5. Server: stay on Node + Hono; no framework swap. Move to the $6 box first (fleet#11599-11605 own it).

## 4. Desktop app spec (Tauri 2)
**Who:** any user eventually; today Tyler and Osman. Each signs in once; the app holds a Better Auth session, so the tenant is decided by `workspace_members`, never by the client.
**Shell:** Tauri 2, Windows first (Tyler's EAGLE laptop), then macOS, Linux. Auto-update through the Tauri updater, signed releases from CI.
**Screens (same SPA):** Leads, Accounts, Clients (owner only), Review queue, Settings (workspace, Connect Google, LinkedIn import).
**Native extras (the reason for a desktop app, not a tab):** system-tray badge with the count of replies waiting under 5 minutes; OS notification on a new reply; global hotkey to open the Roost for the next reply; deep link `eagle://hunt/<key>`; launch at login; offline read cache of the last feed.
**Auth in the app:** the sign-in opens the system browser to `/api/auth/sign-in/social` (Google) and returns by deep link with the session token; stored in the OS keychain (Tauri `stronghold`/keyring plugin), sent as `Authorization: Bearer` (Better Auth bearer plugin).
**Out of scope until a third user:** multi-tenant admin UI, billing, store distribution.
**Acceptance:** Tyler and Osman each install it, sign in, see only their workspace (Osman 403 on Tyler's), get a tray notification on a test reply, and the app updates itself from a signed release.

## 5. Osman's data
- **Roles:** Osman = OWNER of the `osman` workspace (his own search; he can talk to his agent and change it). Tyler = owner of `owner`. Sessions resolve to the email, RLS does the rest.
- **Google:** sign-in asks only `openid`, `email`, `profile` (`eagle/server/src/auth.ts`). Gmail, Calendar and Contacts are a separate, incremental consent: Settings > Connect Google (`eagle/server/src/google_connect.ts`, migration 0097) asks `gmail.readonly`, `gmail.send`, `calendar.readonly` and `contacts.readonly` with `include_granted_scopes=true` and offline access, and stores the refresh token sealed per workspace. Gmail scopes are *restricted*: while the OAuth app is unverified or in **Testing** it is capped at 100 users (Testing: refresh tokens expire after 7 days, re-connect weekly); Google's verification with a CASA security assessment lifts that. Self-host brings its own OAuth client (`self-host/README.md`, Connect Google).
- **LinkedIn:** import only. `POST /rest/linkedinImport` (`src/linkedin.ts`) already parses LinkedIn's own `Connections.csv` and `messages.csv`. Osman re-requests his data export monthly (LinkedIn Settings > Data privacy > Get a copy of your data) and the CSVs are posted to that endpoint with his workspace token. No scraping, no logging in as him with automation: LinkedIn bans for it.
