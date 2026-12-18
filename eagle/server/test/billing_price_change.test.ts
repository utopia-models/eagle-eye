// the owner cards 12-15/16: hosted is $23/month. Stripe prices are immutable, so a changed amount must create a new price and move the
// lookup key onto it (transfer_lookup_key); an unchanged amount reuses the existing price. Prior art: Stripe "Manage prices", lookup keys.
import test from "node:test";
import assert from "node:assert/strict";

test("Pro is $23 and a changed amount transfers the lookup key; unchanged reuses", async () => {
  delete process.env.EAGLE_STRIPE_LIVE; process.env.STRIPE_TEST_KEY = "sk_test_dummy"; process.env.EAGLE_NO_VAULT = "1";
  const calls: { url: string; body: string }[] = [];
  let existing = 2500;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url), body = String(init?.body ?? "");
    calls.push({ url: u, body });
    let data: any = {};
    if (u.includes("/prices?lookup_keys")) data = { data: u.includes("eagle_pro_monthly") ? [{ id: "price_old", unit_amount: existing, currency: "usd", recurring: { interval: "month" }, product: "prod_pro" }] : [{ id: "price_pack", unit_amount: -1, currency: "usd", recurring: null, product: "prod_pack" }] };
    else if (u.includes("/products/search")) data = { data: [{ id: "prod_1" }] };
    else if (u.endsWith("/prices")) data = { id: "price_new" };
    return new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
  }) as any;
  try {
    const b = await import("../src/billing.ts");
    assert.equal(b.PRO.cents, 2300);
    const out = await b.setupCatalog();
    assert.equal(out.eagle_pro_monthly, "price_new");
    const create = calls.find(c => c.url.endsWith("/prices") && c.body.includes("eagle_pro_monthly"))!;
    assert.match(create.body, /unit_amount=2300/);
    assert.match(create.body, /transfer_lookup_key=true/);
    assert.match(create.body, /product=prod_pro/, "the new price stays on the existing product");
    const yearly = calls.find(c => c.url.endsWith("/prices") && c.body.includes("eagle_pro_yearly"))!;
    assert.match(yearly.body, /unit_amount=23000/); assert.match(yearly.body, /recurring%5Binterval%5D=year/);
    assert.equal(b.PRO_YEARLY.cents, 23000);
    existing = 2300; calls.length = 0;
    const again = await b.setupCatalog();
    assert.equal(again.eagle_pro_monthly, "price_old", "unchanged amount reuses the price");
    assert.ok(!calls.some(c => c.url.endsWith("/prices") && c.body.includes("eagle_pro_monthly")));
  } finally { globalThis.fetch = real; }
});
