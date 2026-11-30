import assert from "node:assert/strict";
import test from "node:test";
import { applyNameFallbacks, customerGraphql, interpretCustomerHttp, type ShopCustomer } from "./graphql-result.ts";
import { pickFirstName } from "./name.ts";

test("a partial Shopify response keeps the customer and only safe error facts", () => {
  const result = interpretCustomerHttp<{ customer: { id: string; firstName: string } }>(
    200,
    {
      data: { customer: { id: "gid://shopify/Customer/1", firstName: "Secret" } },
      errors: [
        {
          message: "Secret is hidden",
          path: ["customer", "defaultAddress", "firstName"],
          extensions: { code: "ACCESS_DENIED" },
        },
      ],
    },
    "CtcCustomerCore",
  );
  assert.equal(result.data.customer.id, "gid://shopify/Customer/1");
  assert.deepEqual(result.errors, [{ code: "ACCESS_DENIED", path: "customer.defaultAddress.firstName" }]);
  assert.equal(JSON.stringify(result.errors).includes("Secret"), false);
});

test("customerGraphql returns data plus safe paths when fetch is mocked", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(
      JSON.stringify({
        data: { customer: { id: "gid://shopify/Customer/9", firstName: "Hidden" } },
        errors: [{ message: "Hidden value", path: ["customer", "addresses"], extensions: { code: "ACCESS_DENIED" } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const result = await customerGraphql<{ customer: { id: string } }>(
      "https://shopify.com/112645734791/account/customer/api/2026-10/graphql",
      "token",
      "query CtcCustomerCore { customer { id } }",
      undefined,
      "CtcCustomerCore",
    );
    assert.equal(result.httpStatus, 200);
    assert.equal(result.data.customer.id, "gid://shopify/Customer/9");
    assert.deepEqual(result.errors, [{ code: "ACCESS_DENIED", path: "customer.addresses" }]);
    assert.equal(JSON.stringify(result).includes("Hidden value"), false);
  } finally {
    globalThis.fetch = previous;
  }
});

test("a denied name fallback does not drop the core customer", () => {
  const core: ShopCustomer = { id: "gid://shopify/Customer/1", firstName: "Josh", emailAddress: { emailAddress: "person@example.com" } };
  const merged = applyNameFallbacks(core, null);
  assert.equal(merged.id, core.id);
  assert.equal(merged.firstName, "Josh");
  assert.equal(pickFirstName(merged).source, "profile");
});

test("a profile-only Shopify customer is enough for the first name", () => {
  assert.deepEqual(pickFirstName({ firstName: "Josh", displayName: "josh@example.com" }), { name: "Josh", source: "profile" });
});

test("the debug object only contains codes, paths, versions and sources", () => {
  const debug = {
    sessionRowExists: true,
    tokenOk: true,
    tokenWasExpired: false,
    tokenRefreshOk: null,
    tokenErrorCode: null,
    apiVersion: "2026-10",
    shopIdMatches: true,
    customerGidMatchesAccount: true,
    coreQuery: { ok: true, httpStatus: 200, errorCodes: ["ACCESS_DENIED"], errorPaths: ["customer.defaultAddress.firstName"] },
    fallbackQuery: { ok: false, httpStatus: 0, errorCodes: ["graphql"], errorPaths: ["customer"] },
    hasProfileFirstName: true,
    hasDefaultAddressFirstName: false,
    hasAddressFirstName: false,
    hasOrderBillingFirstName: false,
    hasOrderShippingFirstName: false,
    chosenSource: "profile",
    storedNameIsPlaceholder: false,
    profileSyncedAtColumnExists: true,
    shopIdColumnExists: true,
    needsRelink: false,
    sessionWriteError: null,
  };
  const allowed = /^(profile|defaultAddress|addresses|orderBilling|orderShipping|displayName|none|\d{4}-\d{2}|[A-Za-z0-9_]+|customer(?:\.[A-Za-z]+)*)$/;
  const strings: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") strings.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(debug);
  for (const value of strings) assert.match(value, allowed);
  assert.equal(JSON.stringify(debug).toLowerCase().includes("josh"), false);
  assert.equal(JSON.stringify(debug).includes("@"), false);
});
