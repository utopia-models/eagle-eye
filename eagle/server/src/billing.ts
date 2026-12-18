// Stripe Checkout + customer portal + webhook, plans held on the server (fleet#8893 step 5; axis-05). Plain REST (no SDK): the keys come from the vault.
// EAGLE_STRIPE_LIVE=1 (set on eagle-host /etc/eagle/server.env since 12-18, fleet#16369; Ra's owner server stays in test) uses STRIPE_RESTRICTED_KEY; unset = test mode (STRIPE_TEST_KEY). Credits are one-time packs in our own ledger (credit_ledger).
import { createHmac, timingSafeEqual } from "node:crypto";
import { asApp, withWorkspace, HttpError } from "./db.ts";
import { vault } from "./secrets.ts";

export const LIVE = process.env.EAGLE_STRIPE_LIVE === "1";
export const PACKS: Record<string, { credits: number; cents: number; lookup: string }> = {
  "100": { credits: 100, cents: 1000, lookup: "eagle_credits_100" }, "500": { credits: 500, cents: 4500, lookup: "eagle_credits_500" }, "2000": { credits: 2000, cents: 16000, lookup: "eagle_credits_2000" } };
export const PRO = { cents: 2300, lookup: "eagle_pro_monthly", interval: "month" };   // $23/month hosted (the owner cards 12-15/16)
export const PRO_YEARLY = { cents: 23000, lookup: "eagle_pro_yearly", interval: "year" };   // $230/year = 2 months free (the owner card 12-18 ~13:10 Cairo)
const PLANS: Record<string, typeof PRO> = { pro: PRO, pro_yearly: PRO_YEARLY };
const key = () => vault("utopia", LIVE ? "STRIPE_RESTRICTED_KEY" : "STRIPE_TEST_KEY").then(k => { if (!k) throw new HttpError(503, "billing is not configured"); return k; });

async function stripe(path: string, body?: Record<string, string>, method = body ? "POST" : "GET"): Promise<any> {
  const r = await fetch("https://api.stripe.com/v1" + path, { method, headers: { authorization: `Bearer ${await key()}`, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: body ? new URLSearchParams(body) : undefined, signal: AbortSignal.timeout(20000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, `stripe: ${j?.error?.message ?? r.status}`);
  return j;
}
// The price behind a lookup key must be the amount the app shows; a stale amount (the catalog not re-run after a price change) is refused, never charged.
const priceId = async (lookup: string, cents: number) => {
  const l = await stripe(`/prices?lookup_keys[]=${lookup}&active=true`); const p = l.data?.[0];
  if (!p?.id) throw new HttpError(503, `price ${lookup} is not set up (run the billing setup)`);
  if (Number(p.unit_amount) !== cents) throw new HttpError(503, `price ${lookup} is ${p.unit_amount} cents, expected ${cents} (run the billing setup)`);
  return p.id as string;
};

/** Idempotent: the Pro product + price and the three credit packs, found by lookup_key. */
export async function setupCatalog(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const prod = async (name: string) => { const q = await stripe(`/products/search?query=${encodeURIComponent(`name:'${name}' AND active:'true'`)}`); return q.data?.[0]?.id ?? (await stripe("/products", { name })).id; };
  const price = async (lookup: string, name: string, cents: number, recurring: false | "month" | "year") => {
    // Stripe prices are immutable: when the amount changed, create a new price and move the lookup key onto it
    // (transfer_lookup_key, https://docs.stripe.com/products-prices/manage-prices#lookup-keys); an unchanged amount reuses the price.
    const f = await stripe(`/prices?lookup_keys[]=${lookup}&active=true`); const have = f.data?.[0];
    const same = have && Number(have.unit_amount) === cents && have.currency === "usd" && (have.recurring?.interval ?? null) === (recurring || null);
    if (same) return have.id as string;
    const product = typeof have?.product === "string" ? have.product : have?.product?.id ?? await prod(name);   // keep the existing product: no duplicate on a search lag or a rename
    return (await stripe("/prices", { currency: "usd", unit_amount: String(cents), lookup_key: lookup, product, ...(have ? { transfer_lookup_key: "true" } : {}), ...(recurring ? { "recurring[interval]": recurring } : {}) })).id as string;
  };
  out[PRO.lookup] = await price(PRO.lookup, "Eagle Eye Pro", PRO.cents, "month");
  out[PRO_YEARLY.lookup] = await price(PRO_YEARLY.lookup, "Eagle Eye Pro", PRO_YEARLY.cents, "year");   // same product as monthly once it exists
  for (const p of Object.values(PACKS)) out[p.lookup] = await price(p.lookup, `Eagle Eye credits (${p.credits})`, p.cents, false);
  return out;
}

/** A saved customer from the other Stripe mode (a test customer after go-live, fleet#16369) answers 404 here, as does a deleted one: not usable. */
export async function customerUsable(id: string): Promise<boolean> {
  const r = await fetch(`https://api.stripe.com/v1/customers/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${await key()}` }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return false;
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, `stripe: ${j?.error?.message ?? r.status}`);
  return !j.deleted;
}
async function customerOf(ws: string, email: string): Promise<string> {
  const have = (await withWorkspace(ws, tx => tx.query("select stripe_customer_id c from workspace_billing where workspace_id = $1", [ws]))).rows[0]?.c;
  if (have && await customerUsable(have)) return have;   // else make one in this mode and overwrite the stale id
  const c = await stripe("/customers", { email, "metadata[workspace_id]": ws });
  await asApp(tx => tx.query("select ee_set_customer($1, $2)", [ws, c.id]));
  return c.id;
}
export async function checkout(ws: string, email: string, what: string, origin: string): Promise<{ url: string }> {
  const customer = await customerOf(ws, email);
  const common = { customer, client_reference_id: ws, "metadata[workspace_id]": ws, success_url: `${origin}/?billing=ok`, cancel_url: `${origin}/?billing=cancelled` };
  const plan = PLANS[what];
  if (plan) {
    const s = await stripe("/checkout/sessions", { ...common, mode: "subscription", "line_items[0][price]": await priceId(plan.lookup, plan.cents), "line_items[0][quantity]": "1", "subscription_data[metadata][workspace_id]": ws });
    return { url: s.url };
  }
  const pack = PACKS[what]; if (!pack) throw new HttpError(400, "unknown plan or pack");
  const s = await stripe("/checkout/sessions", { ...common, mode: "payment", "line_items[0][price]": await priceId(pack.lookup, pack.cents), "line_items[0][quantity]": "1", "metadata[credits]": String(pack.credits), "metadata[pack]": what });
  return { url: s.url };
}
export async function portal(ws: string, email: string, origin: string): Promise<{ url: string }> {
  const s = await stripe("/billing_portal/sessions", { customer: await customerOf(ws, email), return_url: origin + "/" });
  return { url: s.url };
}

/** Verify the Stripe-Signature header (t=...,v1=...) over the raw body; 5 minute tolerance. */
export function verifyWebhook(raw: string, header: string, secret: string, now = Date.now()): boolean {
  const parts = Object.fromEntries(header.split(",").map(p => p.split("=") as [string, string]));
  const t = Number(parts.t); if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return header.split(",").filter(p => p.startsWith("v1=")).some(p => { const g = p.slice(3); return g.length === want.length && timingSafeEqual(Buffer.from(g), Buffer.from(want)); });
}
/** Apply one event once (billing_events is the idempotency record). Returns what it did. */
export async function applyEvent(ev: any): Promise<string> {
  const obj = ev.data?.object ?? {};
  let ws: string | null = obj.metadata?.workspace_id || obj.client_reference_id || null;
  if (!ws && obj.customer) ws = (await asApp(tx => tx.query("select ee_workspace_by_customer($1) w", [obj.customer]))).rows[0]?.w ?? null;
  const fresh = (await asApp(tx => tx.query("select ee_billing_event($1, $2, $3) f", [ev.id, ev.type, ws]))).rows[0].f;
  if (!fresh) return "replay";
  if (!ws) return "no workspace";
  if (ev.type === "checkout.session.completed") {
    if (obj.mode === "payment" && obj.payment_status === "paid") {
      const credits = Number(obj.metadata?.credits || 0);
      if (credits > 0) await asApp(tx => tx.query("select ee_credit($1, $2, 'pack', $3, now() + interval '12 months')", [ws, credits, obj.id]));
      return `credits +${credits}`;
    }
    if (obj.mode === "subscription") {
      await asApp(tx => tx.query("select ee_set_plan($1, 'pro', 'active', $2, $3, null, $4)", [ws, obj.customer, obj.subscription, !!ev.livemode]));
      return "pro";
    }
  }
  if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    const active = ev.type !== "customer.subscription.deleted" && ["active", "trialing", "past_due"].includes(obj.status);
    const end = obj.current_period_end ? new Date(obj.current_period_end * 1000).toISOString() : null;
    await asApp(tx => tx.query("select ee_set_plan($1, $2, $3, $4, $5, $6::timestamptz, $7)", [ws, active ? "pro" : "free", active ? "active" : obj.status ?? "canceled", obj.customer, obj.id, end, !!ev.livemode]));
    return active ? "pro" : "free";
  }
  return "ignored";
}
export const webhookSecret = () => vault("utopia", LIVE ? "EAGLE_STRIPE_LIVE_WEBHOOK_SECRET" : "EAGLE_STRIPE_TEST_WEBHOOK_SECRET");
export const publishableKey = () => vault("utopia", LIVE ? "STRIPE_PUBLISHABLE_KEY" : "STRIPE_TEST_PUBLISHABLE_KEY");
