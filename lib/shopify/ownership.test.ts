import assert from "node:assert/strict";
import test from "node:test";
import { mapOwnedPacks, type ShopOrder } from "./ownership.ts";

const pirate = "gid://shopify/Product/16749176979847";
const free = "gid://shopify/Product/16749174817159";
const workbook = "gid://shopify/Product/16749176521095";
const donation = "gid://shopify/Product/16749174784391";
const unknown = "gid://shopify/Product/999";

function order(partial: Partial<ShopOrder> & Pick<ShopOrder, "name" | "financialStatus" | "lineItems">): ShopOrder {
  return { processedAt: "2026-01-02T00:00:00.000Z", cancelledAt: null, ...partial };
}

test("unlocks a paid pack and the free pack once", () => {
  const warnings: string[] = [];
  const owned = mapOwnedPacks(
    [
      order({
        name: "#1001",
        processedAt: "2026-02-01T00:00:00.000Z",
        financialStatus: "PAID",
        lineItems: [
          { productId: pirate, productType: "Questbook", refundableQuantity: 1 },
          { productId: workbook, productType: "Printed Workbook", refundableQuantity: 1 },
          { productId: donation, productType: "Donation", refundableQuantity: 1 },
        ],
      }),
      order({
        name: "#1002",
        processedAt: "2026-01-01T00:00:00.000Z",
        financialStatus: "PAID",
        lineItems: [{ productId: pirate, productType: "Questbook", refundableQuantity: 2 }],
      }),
      order({
        name: "#1003",
        financialStatus: "PAID",
        lineItems: [{ productId: free, productType: "Free Questbook", refundableQuantity: 1 }],
      }),
    ],
    (message) => warnings.push(message),
  );
  const piratePack = owned.find((pack) => pack.handle === "pirate-adventure");
  assert.equal(piratePack?.orderName, "#1002");
  assert.equal(owned.filter((pack) => pack.handle === "pirate-adventure").length, 1);
  assert.equal(owned.some((pack) => pack.handle === "free-mini-quest"), true);
  assert.equal(warnings.length, 0);
});

test("excludes cancelled, refunded, and fully refunded lines", () => {
  const owned = mapOwnedPacks([
    order({ name: "#c", financialStatus: "PAID", cancelledAt: "2026-03-01T00:00:00.000Z", lineItems: [{ productId: pirate, productType: "Questbook", refundableQuantity: 1 }] }),
    order({ name: "#r", financialStatus: "REFUNDED", lineItems: [{ productId: pirate, productType: "Questbook", refundableQuantity: 0 }] }),
    order({ name: "#p", financialStatus: "PARTIALLY_REFUNDED", lineItems: [{ productId: pirate, productType: "Questbook", refundableQuantity: 0 }] }),
    order({ name: "#ok", financialStatus: "PARTIALLY_REFUNDED", lineItems: [{ productId: free, productType: "Free Questbook", refundableQuantity: 1 }] }),
  ]);
  assert.deepEqual(owned.map((pack) => pack.handle), ["free-mini-quest"]);
});

test("a pending order is not unlocked", () => {
  const owned = mapOwnedPacks([
    order({ name: "#wait", financialStatus: "PENDING", lineItems: [{ productId: pirate, productType: "Questbook", refundableQuantity: 1 }] }),
    order({ name: "#hold", financialStatus: "AUTHORIZED", lineItems: [{ productId: free, productType: "Free Questbook", refundableQuantity: 1 }] }),
  ]);
  assert.equal(owned.length, 0);
});

test("a product handle unlocks the pack even when the product id is from an older store", () => {
  const owned = mapOwnedPacks([
    order({
      name: "#move",
      financialStatus: "PAID",
      lineItems: [{ handle: "pirate-adventure", productId: "gid://shopify/Product/1", productType: "Questbook", refundableQuantity: 1 }],
    }),
  ]);
  assert.deepEqual(owned.map((pack) => pack.handle), ["pirate-adventure"]);
});

test("a workbook handle is never a pack, even when the product id is a questbook", () => {
  const owned = mapOwnedPacks([
    order({
      name: "#book",
      financialStatus: "PAID",
      lineItems: [{ handle: "printed-a4-workbook", productId: pirate, productType: "Questbook", refundableQuantity: 1 }],
    }),
  ]);
  assert.equal(owned.length, 0);
});

test("warns on an unknown questbook and ignores other products", () => {
  const warnings: string[] = [];
  const owned = mapOwnedPacks(
    [
      order({
        name: "#u",
        financialStatus: "PAID",
        lineItems: [
          { productId: unknown, productType: "Questbook", refundableQuantity: 1 },
          { productId: "gid://shopify/Product/1", productType: "T-Shirt", refundableQuantity: 1 },
        ],
      }),
    ],
    (message) => warnings.push(message),
  );
  assert.equal(owned.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /999/);
});
