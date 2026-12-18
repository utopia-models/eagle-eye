// fleet#16369 (12-18, Stripe live): a workspace that tried checkout in test mode keeps a test customer id; in live mode that id answers
// 404 resource_missing, so checkout must make a fresh live customer instead of failing. Prior art: Stripe test vs live objects, https://docs.stripe.com/keys#test-live-modes
import test from "node:test";
import assert from "node:assert/strict";

test("a customer id from the other mode (404) or a deleted one is not usable; a live one is", async () => {
  process.env.EAGLE_NO_VAULT = "1"; process.env.STRIPE_TEST_KEY = "sk_test_dummy"; delete process.env.EAGLE_STRIPE_LIVE;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.endsWith("/customers/cus_testmode")) return new Response(JSON.stringify({ error: { code: "resource_missing", message: "No such customer" } }), { status: 404 });
    if (u.endsWith("/customers/cus_deleted")) return new Response(JSON.stringify({ id: "cus_deleted", deleted: true }), { status: 200 });
    if (u.endsWith("/customers/cus_ok")) return new Response(JSON.stringify({ id: "cus_ok" }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
  }) as any;
  try {
    const b = await import("../src/billing.ts");
    assert.equal(await b.customerUsable("cus_testmode"), false);
    assert.equal(await b.customerUsable("cus_deleted"), false);
    assert.equal(await b.customerUsable("cus_ok"), true);
    await assert.rejects(b.customerUsable("cus_other"), /stripe: boom/);
  } finally { globalThis.fetch = real; }
});
