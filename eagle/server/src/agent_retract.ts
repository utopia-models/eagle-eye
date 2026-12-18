// Agent chat retraction (fleet#11620/#11621 test entries): events is append-only (trigger), so a retraction is a NEW event, type
// agent.retract, whose data.ids lists the agent.message / agent.reply ids to hide. GET /api/agent/messages filters them out. No update, no delete.
// CLI: tsx src/agent_retract.ts <workspace-slug> <event-id>...   (a shell on the box is the admin path; there is no HTTP route)
import { pool, withWorkspace, workspaceIdBySlug } from "./db.ts";

export async function retractAgentEvents(ws: string, ids: string[]): Promise<string[]> {
  return withWorkspace(ws, async tx => {
    const hit = (await tx.query(`select id from events where workspace_id = $1 and type in ('agent.message','agent.reply') and id = any($2::uuid[])`, [ws, ids])).rows.map(r => r.id as string);
    if (hit.length) await tx.query(`insert into events (workspace_id, type, actor, data) values ($1, 'agent.retract', $2, $3)`,
      [ws, JSON.stringify({ source: "MANUAL", name: "eagle-admin" }), JSON.stringify({ ids: hit })]);
    return hit;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [slug, ...ids] = process.argv.slice(2);
  try {
    const ws = slug && ids.length ? await workspaceIdBySlug(slug) : null;
    if (!ws) { process.stderr.write("usage: agent_retract.ts <workspace-slug> <event-id>...\n"); process.exitCode = 2; }
    else process.stdout.write(`retracted ${JSON.stringify(await retractAgentEvents(ws, ids))}\n`);
  } finally { await pool.end(); }
}
