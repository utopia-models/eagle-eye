// The DEMO workspace (slug "demo", workspaces.is_demo): a small sales-team story with made-up companies and people, so the live app opens on something real-looking
// without showing anyone's data. Generic names only (".example" domains), no real person, no Upwork. Read-only for every session (readWorkspace in app.ts);
// the rows are written here, through the same typed write paths an agent uses. Idempotent: a second call writes nothing new, it only moves the dates up to today.
import { asOwner, withWorkspace } from "./db.ts";
import { upsertLead } from "./hunts.ts";
import { write, RESOURCES } from "./rest.ts";
import type { Actor } from "./keys.ts";

export const DEMO_SLUG = "demo";
const ACTOR: Actor = { source: "SYSTEM", name: "demo-seed" };
const DAY = 864e5;

const COMPANIES: [string, string, string][] = [   // name, domain slug, what they do (the signal's flavour)
  ["Brightline Logistics", "brightline-logistics", "freight forwarding"], ["Cobalt Health", "cobalt-health", "clinic software"], ["Northwind Foods", "northwind-foods", "grocery distribution"],
  ["Larkspur Energy", "larkspur-energy", "solar installs"], ["Meridian Freight", "meridian-freight", "trucking"], ["Quillpen Studio", "quillpen-studio", "design agency"],
  ["Ironwood Capital", "ironwood-capital", "wealth management"], ["Tidewater Marine", "tidewater-marine", "boat parts"], ["Halcyon Dental Group", "halcyon-dental", "dental clinics"],
  ["Summit Peak Outfitters", "summit-peak", "outdoor retail"], ["Foxglove Labs", "foxglove-labs", "lab automation"], ["Redwood Legal", "redwood-legal", "law firm"],
  ["Pinecrest Realty", "pinecrest-realty", "property management"], ["Copperline Fabrication", "copperline-fab", "metal shop"], ["Velvet Hour Coffee", "velvet-hour", "coffee roaster"],
  ["Orbit Learning", "orbit-learning", "online courses"], ["Granite State Insurance", "granite-state", "insurance broker"], ["Bluebird Staffing", "bluebird-staffing", "staffing"],
  ["Evergreen Builders", "evergreen-builders", "home builder"], ["Harbor Light Hotels", "harbor-light", "boutique hotels"], ["Sable Analytics", "sable-analytics", "data consulting"],
  ["Maple & Vine Catering", "maple-vine", "catering"], ["Crestview Auto Group", "crestview-auto", "car dealerships"], ["Lumen Optics", "lumen-optics", "optical retail"],
  ["Driftwood Surf Co", "driftwood-surf", "surf gear"], ["Kestrel Drone Services", "kestrel-drone", "aerial surveys"], ["Atlas Moving Co", "atlas-moving", "moving company"],
];
const SIGNALS = ["Hiring 3 account executives", "Raised a seed round", "Opened a second office", "Asked for a demo on the website", "Replied to the webinar invite", "New VP of Sales", "Posted a RevOps role", "Visited the pricing page twice"];
const SOURCES = ["manual", "cold", "linkedin", "funding", "import"] as const;
const STAGES = ["new", "new", "new", "new", "qualified", "qualified", "qualified", "qualified", "one_shot", "one_shot", "sent", "sent", "sent", "sent", "replied", "replied", "replied", "passed", "new", "qualified", "sent", "replied", "new", "qualified", "sent"] as const;
/** S2c: the display order, newest first: stages interleave (Found, Contacted, Meeting/Replied, ...) so the first screen of the Leads list already shows the spread. Company indexes. */
const ORDER: number[] = (() => {
  const grp = (f: (st: string) => boolean) => STAGES.map((st, i) => [st, i] as const).filter(([st, i]) => f(st) && i < 25).map(([, i]) => i);
  const found = grp(st => ["new", "qualified", "one_shot", "passed"].includes(st)), sent = grp(st => st === "sent"), rep = grp(st => st === "replied");
  const out: number[] = []; const lists = [found, sent, rep, found, sent, found];
  for (let k = 0; out.length < STAGES.length; k++) { const l = lists[k % lists.length]; if (l.length) out.push(l.shift()!); if (k > 200) break; }
  for (let i = 0; i < COMPANIES.length; i++) if (!out.includes(i)) out.push(i);   // the companies past the stage list (their stage wraps)
  return out;
})();
const PEOPLE: [string, string, number][] = [   // full name, title, company index
  ["Maya Okafor", "Head of Operations", 0], ["Daniel Reyes", "Chief Executive Officer", 1], ["Priya Natarajan", "VP Sales", 2], ["Tom Lindqvist", "Founder", 3], ["Grace Whitaker", "Director of Growth", 4],
  ["Samir Haddad", "Managing Partner", 6], ["Elena Marchetti", "Owner", 8], ["Jonas Berg", "Head of Revenue", 10], ["Aisha Rahman", "Practice Manager", 11], ["Ben Castillo", "Operations Lead", 12],
  ["Nora Sullivan", "Co-founder", 15], ["Hiro Tanaka", "General Manager", 19], ["Lucy Armstrong", "Sales Director", 20],
];
const ACCOUNTS: [number, string, string, number][] = [   // person index, kind, stage, value in dollars
  [0, "client", "active", 18000], [1, "client", "onboarding", 24000], [2, "warm_prospect", "proposal", 12000], [3, "client", "active", 9500], [4, "warm_prospect", "call_booked", 15000],
  [5, "client", "active", 31000], [6, "warm_prospect", "replied", 6000], [7, "partner", "active", 0], [8, "client", "onboarding", 14000], [9, "warm_prospect", "proposal", 8500],
  [10, "network", "active", 0], [11, "client", "active", 22000],
];
const DEALS: [number, string, string, string][] = [   // person index, stage (pipeline "sales"), title
  [2, "proposal", "Pilot for the sales team", "Priya Natarajan"], [4, "replied", "Outbound sequence rollout", "Grace Whitaker"], [6, "vsl_sent", "Lead follow-up automation", "Elena Marchetti"],
  [9, "proposal", "Quarterly pipeline review", "Ben Castillo"], [0, "won", "Annual plan", "Maya Okafor"], [12, "lost", "Starter plan", "Lucy Armstrong"],
];
const TASKS: [number, string, number][] = [   // account index, what, due in days
  [2, "Send the proposal draft", 1], [4, "Confirm the call time", 2], [6, "Reply to the pricing question", 0], [9, "Follow up on the proposal", 3], [1, "Book the kickoff call", 4], [8, "Share the onboarding checklist", 2], [11, "Quarterly check-in", 7],
];

/** Create the demo workspace and its rows when it is missing; otherwise only move its dates up to today. Safe to call on every start. */
export async function seedDemo(): Promise<{ slug: string; created: boolean }> {
  const ws = await asOwner(async tx => {
    const r = (await tx.query(`insert into workspaces (slug, name, is_demo) values ($1, 'Harbor Sales (demo)', true)
      on conflict (slug) do update set is_demo = true, deleted_at = null returning id, (xmax = 0) as created`, [DEMO_SLUG])).rows[0];
    await tx.query(`insert into lead_sources (workspace_id, key, label, icon, version, extension_table, fields_schema, account_rules)
      values ($1, 'founder', 'Leads', 'job', '0.2.0', 'job_posts', '{}'::jsonb, '{"kind":"client","account_when":{"reply_status":"won"}}'::jsonb) on conflict (workspace_id, key) do nothing`, [r.id]);
    return r;
  });
  const have = await withWorkspace(ws.id, async tx => Number((await tx.query("select count(*) n from leads")).rows[0].n));
  if (have > 0) { await refreshDemoDates(ws.id); await withWorkspace(ws.id, tx => ensureMeetings(tx, ws.id)); return { slug: DEMO_SLUG, created: false }; }
  await writeStory(ws.id);
  return { slug: DEMO_SLUG, created: true };
}

/** Self-host first run: the owner's own workspace gets the same made-up story once, so the first screen is not empty (delete it from the app; it is never written back). */
export async function seedSample(wsId: string): Promise<boolean> {
  const done = await withWorkspace(wsId, async tx => (await tx.query("select 1 from workspace_settings where key = 'sample_seeded'")).rowCount);
  const empty = await withWorkspace(wsId, async tx => Number((await tx.query("select count(*) n from leads")).rows[0].n)) === 0;
  if (done) return false;
  if (!empty) { await withWorkspace(wsId, tx => tx.query("insert into workspace_settings (workspace_id, key, value) values ($1, 'sample_seeded', 'true'::jsonb) on conflict do nothing", [wsId])); return false; }   // their own leads came first: the made-up ones never join them later
  await asOwner(tx => tx.query(`insert into lead_sources (workspace_id, key, label, icon, version, extension_table, fields_schema, account_rules)
    values ($1, 'founder', 'Leads', 'job', '0.2.0', 'job_posts', '{}'::jsonb, '{"kind":"client","account_when":{"reply_status":"won"}}'::jsonb) on conflict (workspace_id, key) do nothing`, [wsId]));
  await writeStory(wsId);
  await withWorkspace(wsId, tx => tx.query("insert into workspace_settings (workspace_id, key, value) values ($1, 'sample_seeded', 'true'::jsonb) on conflict do nothing", [wsId]));
  return true;
}

async function writeStory(wsId: string): Promise<void> {
  const ws = { id: wsId };
  const now = Date.now();
  await withWorkspace(ws.id, async tx => {
    const companyId: string[] = [];
    for (const [name, slug] of COMPANIES) companyId.push((await write(tx, RESOURCES.companies, ws.id, ACTOR, { name, domain: `${slug}.example` }, true)).row.id);
    const personId: string[] = [];
    for (const [fullName, title, ci] of PEOPLE) {
      const first = fullName.split(" ")[0].toLowerCase();
      personId.push((await write(tx, RESOURCES.people, ws.id, ACTOR, { fullName, title, companyId: companyId[ci], email: `${first}@${COMPANIES[ci][1]}.example`, source: "manual" }, true)).row.id);
    }
    const itemId: string[] = [];
    for (let i = 0; i < COMPANIES.length; i++) {
      const [name, slug, what] = COMPANIES[i];
      const stage = STAGES[i % STAGES.length];
      const pi = PEOPLE.findIndex(p => p[2] === i);
      const hours = 1 + ORDER.indexOf(i) * 0.5;   // newest first, all inside the last 14 hours: the Leads list shows today's posts
      const out = await upsertLead(tx, ws.id, ACTOR, {
        leadSource: "founder", externalId: `demo-${slug}`, target: name, signal: SIGNALS[i % SIGNALS.length], signalAt: new Date(now - hours * 3600e3).toISOString(),
        fit: 45 + ((i * 17) % 50), stage, source: SOURCES[i % SOURCES.length], replyStatus: stage === "replied" ? "replied" : "none",
        companyId: companyId[i], ...(pi >= 0 ? { personId: personId[pi] } : {}),
        jobPost: { title: SIGNALS[i % SIGNALS.length], board: "Demo", postedAt: new Date(now - hours * 3600e3).toISOString(), location: "Remote", sourceUrl: `https://${slug}.example/about` },
        details: { post: true, company_type: what, src: "Demo data",
          ...(stage === "new" ? { build_started: new Date(now - hours * 3600e3 + 600e3).toISOString() } : {}),
          ...(stage === "qualified" || stage === "one_shot" ? { ready_at: new Date(now - hours * 3600e3 + 1800e3).toISOString() } : {}) },
      } as any, true);
      itemId.push(out.row.id);
      if (stage === "sent" || stage === "replied")   // a sent email is what makes a lead row Sent in the list
        await tx.query(`insert into touches (workspace_id, item_id, channel, status, step, sent_at, provider_id) values ($1, $2, 'email', 'sent', 'offer', $3, $4)
          on conflict (workspace_id, channel, provider_id) do nothing`, [ws.id, out.row.id, new Date(now - hours * 3600e3 + 3600e3).toISOString(), `demo-${slug}-1`]);
    }
    await ensureMeetings(tx, ws.id);
    const accountId: string[] = [];
    for (const [pi, kind, stage, dollars] of ACCOUNTS)
      accountId.push((await write(tx, RESOURCES.accounts, ws.id, ACTOR, { personId: personId[pi], companyId: companyId[PEOPLE[pi][2]], kind, stage, status: "active", origin: "demo", valueCents: dollars * 100, notes: "Made-up demo account." }, true)).row.id);
    for (const [pi, stage, title, contact] of DEALS)
      await tx.query(`insert into job_applications (workspace_id, pipeline, stage, person_id, company_id, source, title, contact, opened_at, closed_at)
        values ($1, 'sales', $2, $3, $4, 'demo', $5, $6, now() - interval '9 days', case when $2 in ('won','lost') then now() - interval '2 days' end)`,
        [ws.id, stage, personId[pi], companyId[PEOPLE[pi][2]], title, contact]);
    let n = 0;
    for (const [ai, what, due] of TASKS)
      await write(tx, RESOURCES.nextSteps, ws.id, ACTOR, { accountId: accountId[ai], what, owner: "demo", dueAt: new Date(now + due * DAY).toISOString(), sourceKey: `demo-task-${n++}` }, true);
  });
}

/** S2c: a believable spread of stages: two of the replied leads have a booked call (a sent "Call 1" touch is the Call booked rung, which the product reads as Meeting).
 *  Idempotent: the provider id is fixed, so a restart or an already-seeded demo workspace gets them once. */
const MEETING_SLUGS = ["velvet-hour", "orbit-learning"] as const;
async function ensureMeetings(tx: any, ws: string) {
  for (const slug of MEETING_SLUGS) {
    const lead = (await tx.query("select id, signal_at from leads where external_id = $1 and stage = 'replied'", [`demo-${slug}`])).rows[0];
    if (!lead) continue;
    await tx.query(`insert into touches (workspace_id, item_id, channel, status, step, sent_at, provider_id) values ($1, $2, 'call', 'sent', 'dial_1', $3, $4)
      on conflict (workspace_id, channel, provider_id) do nothing`, [ws, lead.id, new Date(Date.parse(lead.signal_at) + 5400e3).toISOString(), `demo-${slug}-call`]);
  }
}

/** The story stays current: when the newest demo lead is more than 2 hours old, every demo date moves forward by the gap. */
async function refreshDemoDates(ws: string) {
  await withWorkspace(ws, async tx => {
    const gap = (await tx.query("select extract(epoch from now() - max(signal_at)) as s from leads")).rows[0].s;
    const top = (await tx.query("select external_id from leads order by signal_at desc, id limit 3")).rows.map((r: any) => r.external_id).join();
    const reorder = top !== ORDER.slice(0, 3).map(i => `demo-${COMPANIES[i][1]}`).join();   // an older seed left the stages in company order: put them in the interleaved display order once
    if (gap == null || (gap < 7200 && !reorder)) return;   // the newest lead is over 2 hours old (or the order is old): move the story forward
    const iv = `${Math.floor(gap / 60) - 60} minutes`;
    // every lead gets its place in the last 14 hours again, newest first (the display order), its email touch 30 minutes after the post
    const slugs = ORDER.map(i => `demo-${COMPANIES[i][1]}`);
    await tx.query(`with r as (select id, coalesce(nullif(array_position($1::text[], external_id), 0), 99) - 1 as k from leads)
      update leads l set signal_at = now() - make_interval(mins => 60 + 30 * r.k::int), found_at = now() - make_interval(mins => 50 + 30 * r.k::int) from r where r.id = l.id`, [slugs]);
    await tx.query("update touches t set sent_at = l.signal_at + (case when t.step = 'dial_1' then interval '90 minutes' else interval '30 minutes' end) from leads l where l.id = t.item_id");
    if (gap >= 7200) await tx.query("update next_steps set due_at = due_at + $1::interval where due_at is not null", [iv]);
  });
}
