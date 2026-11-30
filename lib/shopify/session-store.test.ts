import assert from "node:assert/strict";
import test from "node:test";
import {
  persistShopSession,
  readDebugSession,
  relinkAction,
  relinkHref,
  type DbError,
  type SessionStore,
  type SessionWrite,
} from "./session-store.ts";

function sample(accountId: string, customerGid = "gid://shopify/Customer/1"): SessionWrite {
  return {
    accountId,
    customerGid,
    sub: "shop-subject",
    accessToken: "sealed-access",
    accessExpiresAt: "2099-01-01T00:00:00.000Z",
    refreshToken: "sealed-refresh",
    idToken: "sealed-id",
    shopId: "112645734791",
    profileSyncedAt: "2099-01-01T00:00:00.000Z",
  };
}

function memoryStore(options: { missing?: string[]; fail?: DbError } = {}): SessionStore & { rows: Map<string, Record<string, unknown>> } {
  const rows = new Map<string, Record<string, unknown>>();
  const byCustomer = new Map<string, string>();
  return {
    rows,
    async upsert(row) {
      if (options.fail) return { error: options.fail };
      for (const column of options.missing ?? []) {
        if (column in row) {
          return { error: { code: "PGRST204", message: `Could not find the '${column}' column of 'shopify_customer_sessions' in the schema cache` } };
        }
      }
      const customerGid = String(row.customer_gid);
      const owner = byCustomer.get(customerGid);
      if (owner && owner !== row.account_id) {
        return { error: { code: "23505", message: `duplicate key value violates unique constraint (customer_gid)=(${customerGid})` } };
      }
      const stored = { ...row };
      rows.set(String(row.account_id), stored);
      byCustomer.set(customerGid, String(row.account_id));
      return { error: null };
    },
    async deleteOtherCustomer(customerGid, accountId) {
      const owner = byCustomer.get(customerGid);
      if (owner && owner !== accountId) {
        rows.delete(owner);
        byCustomer.delete(customerGid);
      }
      return { error: null };
    },
    async selectByAccount(accountId) {
      return { data: rows.get(accountId) ?? null, error: null };
    },
  };
}

test("callback stores the shop session and profile-debug finds that row", async () => {
  const store = memoryStore();
  const wrote = await persistShopSession(store, sample("signed-in-user"));
  assert.equal(wrote.ok, true);
  assert.deepEqual(wrote.omittedColumns, []);
  const found = await readDebugSession(store, "signed-in-user", null);
  assert.equal(found.sessionRowExists, true);
  assert.equal(found.sessionWriteError, null);
  assert.equal(found.row?.customer_gid, "gid://shopify/Customer/1");
  assert.equal(found.row?.shop_id, "112645734791");
  const other = await readDebugSession(store, "someone-else", null);
  assert.equal(other.sessionRowExists, false);
});

test("a customer session already stored on another account moves to the signed-in account", async () => {
  const store = memoryStore();
  await persistShopSession(store, sample("old-account"));
  const moved = await persistShopSession(store, sample("signed-in-user"));
  assert.equal(moved.ok, true);
  assert.equal((await readDebugSession(store, "signed-in-user", null)).sessionRowExists, true);
  assert.equal((await readDebugSession(store, "old-account", null)).sessionRowExists, false);
});

test("a missing shop_id column does not drop the session row", async () => {
  const store = memoryStore({ missing: ["shop_id", "profile_synced_at"] });
  const wrote = await persistShopSession(store, sample("signed-in-user"));
  assert.equal(wrote.ok, true);
  assert.deepEqual([...wrote.omittedColumns].sort(), ["profile_synced_at", "shop_id"]);
  const found = await readDebugSession(store, "signed-in-user", null);
  assert.equal(found.sessionRowExists, true);
  assert.equal(found.row?.access_token, "sealed-access");
  assert.equal("shop_id" in (found.row ?? {}), false);
});

test("a failed session write is surfaced without secrets", async () => {
  const store = memoryStore({
    fail: { code: "42501", message: "permission denied for shpat_secret and person@example.com gid://shopify/Customer/99" },
  });
  const wrote = await persistShopSession(store, sample("signed-in-user"));
  assert.equal(wrote.ok, false);
  assert.equal(wrote.error?.code, "42501");
  assert.equal(wrote.error?.message.includes("shpat_"), false);
  assert.equal(wrote.error?.message.includes("@"), false);
  assert.equal(wrote.error?.message.includes("gid://"), false);
  const found = await readDebugSession(store, "signed-in-user", wrote.error);
  assert.equal(found.sessionRowExists, false);
  assert.equal(found.sessionWriteError?.code, "42501");
  assert.equal(JSON.stringify(found).includes("person@example.com"), false);
});

test("needsRelink sends the user through Shopify sign-in once and does not loop", () => {
  assert.equal(relinkAction({ needsRelink: true, alreadyAttempted: false }), "signin");
  assert.equal(relinkAction({ needsRelink: true, alreadyAttempted: true }), "stay");
  assert.equal(relinkAction({ needsRelink: false, alreadyAttempted: false }), "stay");
  assert.equal(relinkHref("/onboarding"), "/auth/shopify/relink?returnTo=%2Fonboarding");
  assert.equal(relinkHref("https://evil.example/steal"), "/auth/shopify/relink?returnTo=%2Fclub");
});
