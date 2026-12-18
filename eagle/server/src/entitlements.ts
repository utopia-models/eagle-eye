// What a workspace may do. The server holds the plan; the apps hold nothing (axis-05). Free: 1 lead type, 100 leads a month, 1 member.
// Pro: all three lead types, no monthly cap, 3 members. The 14-day Pro trial is a row at sign-in (no card); when it ends the workspace is Free again, never locked out.
import { withWorkspace, HttpError } from "./db.ts";

export type Ent = { plan: "free" | "pro"; status: string; trial: boolean; trialEndsAt: string | null; periodEnd: string | null; credits: number;
  features: string[]; limits: { leadTypes: number; leadsPerMonth: number | null; members: number } };
const FREE = { leadTypes: 1, leadsPerMonth: 100, members: 1 }, PRO = { leadTypes: 3, leadsPerMonth: null as number | null, members: 3 };

export async function entitlements(ws: string): Promise<Ent> {
  return withWorkspace(ws, async tx => {
    const b = (await tx.query("select plan, status, trial_ends_at, current_period_end from workspace_billing where workspace_id = $1", [ws])).rows[0];
    const credits = (await tx.query("select coalesce(sum(delta), 0)::int n from credit_ledger where workspace_id = $1 and (expires_at is null or expires_at > now())", [ws])).rows[0].n;
    const trialing = b?.status === "trialing" && b.trial_ends_at && new Date(b.trial_ends_at) > new Date();
    const paid = b?.plan === "pro" && (["active", "owner", "past_due"].includes(b.status) || trialing);
    return { plan: paid ? "pro" : "free", status: b?.status ?? "none", trial: !!trialing, trialEndsAt: b?.trial_ends_at ?? null, periodEnd: b?.current_period_end ?? null, credits,
      features: paid ? ["lead_types_all", "no_monthly_cap", "members_3", "api"] : ["lead_types_1", "monthly_cap_100"], limits: paid ? PRO : FREE };
  });
}
/** 402 with what to do, for a feature the plan does not include. */
export async function requirePro(ws: string, what: string): Promise<Ent> {
  const e = await entitlements(ws);
  if (e.plan !== "pro") throw new HttpError(402, `${what} is on the Pro plan`, { upgrade: true, plan: e.plan });
  return e;
}
