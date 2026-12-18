import test from "node:test";
import assert from "node:assert/strict";
import { rewriteDemoHost } from "../src/demo_url.ts";

test("UTO-17852: no row link names the retired demos host", () => {
  assert.equal(rewriteDemoHost("https://demos.example.com/757037/"), "https://example.com/for/757037/");
  assert.equal(rewriteDemoHost("https://DEMOS.example.com/981222/mvp/"), "https://example.com/for/981222/");
  assert.equal(rewriteDemoHost("https://demos.example.com/"), null);
  assert.equal(rewriteDemoHost("https://example.com/for/acme/"), "https://example.com/for/acme/");
  assert.equal(rewriteDemoHost(null), null);
});
