import assert from "node:assert/strict";
import test from "node:test";
import { shopSignInRequired, tokenNeedsRefresh } from "./token.ts";

test("an expired shop token is refreshed and a fresh one is kept", () => {
  const now = Date.parse("2026-03-01T12:00:00.000Z");
  assert.equal(tokenNeedsRefresh(now - 1000, now), true);
  assert.equal(tokenNeedsRefresh(now + 30_000, now), true);
  assert.equal(tokenNeedsRefresh(now + 10 * 60_000, now), false);
});

test("shop sign-in is required only when the refresh token is rejected", () => {
  assert.equal(shopSignInRequired("invalid_token"), true);
  assert.equal(shopSignInRequired("invalid_grant"), true);
  assert.equal(shopSignInRequired("http_401"), true);
  assert.equal(shopSignInRequired("throttled"), false);
  assert.equal(shopSignInRequired("db"), false);
});
