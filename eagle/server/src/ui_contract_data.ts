// Feature #16599 / Task #16601: the one list of the words Eagle Eye shows (stages, lead tabs, source families, posted windows, campaign types, speed labels, nav tabs), served at
// GET /api/v2/ui-contract so the web and the phone read the same words, and checked against both by eagle/mobile/scripts/parity-check.ts (Task #16604).
// Stages and campaign types are imported from the modules that already own them, the stage and campaign words have one owner; the other lists are copied here and checked against both surfaces by the parity script. Prior art: Expo EAS Update manifests (a content hash names a version) | https://docs.expo.dev/eas-update/introduction/ | copy
import { createHash } from "node:crypto";
import { STAGE_LABEL } from "./lead_summary.ts";
import { STAGES as JOURNEY } from "./journey.ts";
import { LABELS as CAMPAIGN } from "./campaign_data.ts";

const body = {
  stages: Object.entries(STAGE_LABEL).map(([key, label]) => ({ key, label })),
  journey: JOURNEY.map(([key, label]) => ({ key, label })),
  states: [{ key: "active", label: "Active" }, { key: "posted", label: "Lead" }, { key: "sent", label: "Contacted" }],
  families: [{ key: "upwork", label: "Freelance marketplaces" }, { key: "founder", label: "Job boards" }, { key: "gov_contract", label: "Government contracts" }, { key: "sprint", label: "Sprint" }, { key: "investor", label: "Investor" }],
  leadTabs: [{ key: "overview", label: "Overview" }, { key: "application", label: "Application" }, { key: "campaigns", label: "Direct Outreach", labelFor: { upwork: "Proposal" } }, { key: "company", label: "Company" }],
  navTabs: [{ key: "leads", label: "Leads", platforms: ["web", "mobile"] }, { key: "accounts", label: "Accounts", platforms: ["web", "mobile"] }, { key: "data", label: "Data", platforms: ["web", "mobile"] },
    { key: "startups", label: "Job boards", platforms: ["mobile"] }, { key: "live", label: "Live", platforms: ["mobile"] }],
  posted: [{ key: "all", label: "All time" }, { key: "week", label: "Last 7 days" }, { key: "3d", label: "Last 3 days" }, { key: "today", label: "Today" }, { key: "hour", label: "Last hour" }],   // 12-20: All time is the default
  campaignTypes: Object.entries(CAMPAIGN).map(([key, label]) => ({ key, label })),
  speedLabels: { posted_to_applied: "Posted to applied", found_to_applied: "Found to applied" },
};
export const UI_CONTRACT = { version: createHash("sha1").update(JSON.stringify(body)).digest("hex").slice(0, 12), ...body };
