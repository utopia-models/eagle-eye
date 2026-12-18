// UTO-12691 (the owner's cards 12-10 ~20:25 Cairo): ONE table of demo variants (ab_assignments, migration 0058), 245 a side, assigned at
// random at the first touch (ab_arm), the outcome read from replies (positive, booked) through lead_replies. This file is the one
// reader (GET /api/ab) and the one assigner (POST /api/ab/arm) every sender calls before it writes a lead's first touch.
import { z } from "zod";
import type { Tx } from "./db.ts";

export const DEMO_EXPERIMENT = "demo-1210";
export const PER_ARM = 245;   // decided 12-10: 80% power at 5% significance for 3% vs 9% (research leads-1210 §5)

const ArmIn = z.object({ itemId: z.string().uuid(), experiment: z.string().min(1).max(80).default(DEMO_EXPERIMENT) });

/** The lead's arm ('demo' | 'plain'), drawn once; null when both sides are full or the lead's first touch already went. */
export async function abArm(tx: Tx, ws: string, raw: unknown): Promise<{ experiment: string; itemId: string; arm: string | null }> {
  const { itemId, experiment } = ArmIn.parse(raw);
  const arm = (await tx.query(`select ab_arm($1, $2, $3, $4) as arm`, [ws, experiment, itemId, PER_ARM])).rows[0].arm as string | null;
  return { experiment, itemId, arm };
}

export type AbRow = { arm: string; per_arm: number; assigned: number; sent: number; replied: number; positive: number; booked: number; is_full: boolean };

/** THE reader: per arm assigned / sent / replied / positive / booked for one experiment (the view ab_results). */
export async function abResults(tx: Tx, experiment = DEMO_EXPERIMENT) {
  const rows = (await tx.query(`select arm, per_arm, assigned, sent, replied, positive, booked, is_full from ab_results
    where experiment = $1 and workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid order by arm`, [experiment])).rows as AbRow[];
  return { experiment, per_arm: PER_ARM, arms: rows, done: rows.length === 2 && rows.every(r => r.sent >= r.per_arm) };
}
