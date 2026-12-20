// eagle-worker: pg-boss on the same Postgres (no Redis). On Ra it runs inside the server process (EAGLE_WORKER=1)
// to keep RAM low; `tsx src/worker.ts` runs it standalone, as the compose `worker` service will.
import { PgBoss } from "pg-boss";
import { fileURLToPath } from "node:url";
import { PG_CONFIG, asOwner } from "./db.ts";

let boss: PgBoss | null = null;

export async function startWorker() {
  boss = new PgBoss({ ...(PG_CONFIG as any), schema: "pgboss", max: 2 });
  boss.on("error", e => console.error("pg-boss", e.message));
  await boss.start();

  // Copy of Twenty engine/trash-cleanup: cron '10 0 * * *', hard-delete rows soft-deleted > 30 days ago, batch 1,000.
  // Rows still referenced (events are append-only and keep their item/account) stay: history is never orphaned.
  await boss.createQueue("trash-purge");
  await boss.schedule("trash-purge", "10 0 * * *");
  await boss.work("trash-purge", async () => {
    const out: Record<string, number> = {};
    await asOwner(async tx => {
      for (const t of ["recordings", "one_shots", "leads", "accounts", "people", "companies"]) {
        const ref = t === "leads" ? "and not exists (select 1 from events e where e.item_id = x.id) and not exists (select 1 from touches t where t.item_id = x.id)"
          : t === "accounts" ? "and not exists (select 1 from events e where e.account_id = x.id)" : "";
        const r = await tx.query(`delete from ${t} x where x.id in (select id from ${t} where deleted_at < now() - interval '30 days' limit 1000) ${ref}`).catch(() => ({ rowCount: 0 }));
        out[t] = r.rowCount ?? 0;
      }
    });
    console.log("trash-purge", JSON.stringify(out));
  });

  // Live ingest every 5 min: spike live rows -> API (idempotent source ids). Off with EAGLE_INGEST=0.
  if (process.env.EAGLE_INGEST !== "0") {
    await boss.createQueue("ingest-live");
    await boss.schedule("ingest-live", "*/5 * * * *");
    await boss.work("ingest-live", async () => {
      const { runIngest } = await import("./ingest.ts");
      const r = await runIngest({});
      console.log("ingest-live", JSON.stringify(r.summary));
    });
  }
  // The hunt rows' real outcome (the owner 12-04): applications.db + the send logs -> leads stage and details.application, every 5 min and once at start. Off with EAGLE_OUTCOMES=0.
  if (process.env.EAGLE_OUTCOMES !== "0") {
    const { syncOutcomes } = await import("./outcome.ts");
    const run = async () => { const r = await syncOutcomes(); console.log("outcome-sync", JSON.stringify(r)); };
    await boss.createQueue("outcome-sync");
    await boss.schedule("outcome-sync", "*/5 * * * *");
    await boss.work("outcome-sync", run);
    void run().catch(e => console.error("outcome-sync", e.message));
  }
  // The shared public feed (fleet#8893): one poll of every public source for all workspaces every 10 min, then each workspace's fit filter writes its own leads. Off with EAGLE_FEEDS=0.
  if (process.env.EAGLE_FEEDS === "1") {   // on only where customers live (eagle-host sets it); the owner's box never polls the public feeds
    const { pollFeeds, matchAll } = await import("./feeds.ts");
    const run = async () => { const p = await pollFeeds(); const m = await matchAll(); console.log("public-feed", JSON.stringify(p), "matched", JSON.stringify(Object.values(m))); };
    await boss.createQueue("public-feed");
    await boss.schedule("public-feed", "*/10 * * * *");
    await boss.work("public-feed", run);
    void run().catch(e => console.error("public-feed", e.message));
  }
  // Follow-ups days 3/7/14 (card 11-21 ~8:50 PM): scan every 5 min, one delayed job per follow-up. Off with EAGLE_FOLLOWUPS=0.
  if (process.env.EAGLE_FOLLOWUPS !== "0") {
    const { registerFollowups } = await import("./followups.ts");
    await registerFollowups(boss);
  }
  // Connect Google (migration 0097): every connected mailbox's new INBOX mail -> replies of its leads and accounts, every 5 min; Off with EAGLE_GOOGLE_SYNC=0.
  if (process.env.EAGLE_GOOGLE_SYNC !== "0") {
    // then every due campaign touch sends on its own (the owner 12-20, autonomous by default): the sync runs first, so a reply or bounce that just came in stops it
    const { syncAll, dispatchAll } = await import("./google_connect.ts");
    await boss.createQueue("google-sync");
    await boss.schedule("google-sync", "*/5 * * * *");
    await boss.work("google-sync", async () => {
      const r = await syncAll(); if (Object.keys(r).length) console.log("google-sync", JSON.stringify(r));
      const d = await dispatchAll(); if (Object.keys(d).length) console.log("google-send", JSON.stringify(d));
    });
  }
  return boss;
}

export async function stopWorker() { await boss?.stop({ graceful: true, timeout: 5000 }).catch(() => {}); boss = null; }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startWorker().then(() => console.log("worker up"));
}
