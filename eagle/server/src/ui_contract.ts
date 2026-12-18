// Task #16601: GET /api/v2/ui-contract. The list itself is ui_contract_data.ts (pure, so the CI parity check can import it without the server).
import type { Hono } from "hono";
import { UI_CONTRACT } from "./ui_contract_data.ts";
export { UI_CONTRACT };

export function uiContractRoutes(app: Hono<any>) {
  app.get("/api/v2/ui-contract", async c => {
    if ((c.req.header("if-none-match") ?? "").includes(`"${UI_CONTRACT.version}"`)) return c.body(null, 304);
    c.header("etag", `"${UI_CONTRACT.version}"`); c.header("cache-control", "no-cache");
    return c.json(UI_CONTRACT);
  });
}
