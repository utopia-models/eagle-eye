// One-shot Stripe catalog setup (Pro + credit packs, found by lookup key; a changed amount moves the key to a new price).
// Test mode unless EAGLE_STRIPE_LIVE=1: running it live changes what customers are charged, so it is a deliberate money step.
import { LIVE, setupCatalog } from "./billing.ts";
console.log(JSON.stringify({ live: LIVE, prices: await setupCatalog() }, null, 2));
process.exit(0);
