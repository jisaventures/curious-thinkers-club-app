import assert from "node:assert/strict";
import test from "node:test";
import type { ShopOrder } from "./ownership.ts";
import { mapOwnedPacks, summarizeOrders } from "./pack-link.ts";

const pirate = "gid://shopify/Product/16749176979847";
const free = "gid://shopify/Product/16749174817159";

function order(partial: Partial<ShopOrder> & Pick<ShopOrder, "name" | "financialStatus" | "lineItems">): ShopOrder {
  return { processedAt: "2026-01-02T00:00:00.000Z", cancelledAt: null, ...partial };
}

test("a paid quest and a £0 free quest unlock, and the earliest order is kept", () => {
  const owned = mapOwnedPacks([
    order({
      name: "#1001",
      processedAt: "2026-02-01T00:00:00.000Z",
      financialStatus: "PAID",
      lineItems: [{ handle: "pirate-adventure", productId: pirate, productType: "Questbook", refundableQuantity: 1 }],
    }),
    order({
      name: "#1002",
      processedAt: "2026-01-01T00:00:00.000Z",
      financialStatus: "PAID",
      lineItems: [{ handle: "pirate-adventure", productId: pirate, productType: "Questbook", refundableQuantity: 2 }],
    }),
    order({
      name: "#CTC-1002",
      financialStatus: "PAID",
      totalAmount: "0.00",
      lineItems: [{ handle: "free-mini-quest", productId: free, productType: "Free Questbook", refundableQuantity: 1 }],
    }),
  ]);
  assert.equal(owned.find((pack) => pack.handle === "pirate-adventure")?.orderName, "#1002");
  assert.equal(owned.some((pack) => pack.handle === "free-mini-quest"), true);
});

test("cancelled, refunded, donation and printed workbook lines are not owned", () => {
  const owned = mapOwnedPacks([
    order({ name: "#c", financialStatus: "PAID", cancelledAt: "2026-03-01T00:00:00.000Z", lineItems: [{ handle: "pirate-adventure", productId: pirate, productType: "Questbook", refundableQuantity: 1 }] }),
    order({ name: "#r", financialStatus: "REFUNDED", lineItems: [{ handle: "pirate-adventure", productId: pirate, productType: "Questbook", refundableQuantity: 0 }] }),
    order({ name: "#d", financialStatus: "PAID", lineItems: [{ handle: "extra-donation", productId: "gid://shopify/Product/9", productType: "Donation", refundableQuantity: 1 }] }),
    order({ name: "#w", financialStatus: "PAID", lineItems: [{ handle: "printed-a4-workbook", productId: "gid://shopify/Product/8", productType: "Printed Workbook", refundableQuantity: 1 }] }),
  ]);
  assert.equal(owned.length, 0);
});

test("a pending paid order waits, and a pending £0 order unlocks", () => {
  const owned = mapOwnedPacks([
    order({ name: "#wait", financialStatus: "PENDING", totalAmount: "8.99", lineItems: [{ handle: "pirate-adventure", productId: pirate, productType: "Questbook", refundableQuantity: 1 }] }),
    order({ name: "#free", financialStatus: "PENDING", totalAmount: "0.00", lineItems: [{ handle: "free-mini-quest", productId: free, productType: "Free Questbook", refundableQuantity: null }] }),
  ]);
  assert.deepEqual(owned.map((pack) => pack.handle), ["free-mini-quest"]);
});

test("the pack summary does not include the order name", () => {
  const summary = summarizeOrders([
    order({
      name: "Secret #1001",
      financialStatus: "PAID",
      lineItems: [
        { handle: "free-mini-quest", productId: free, productType: "Free Questbook", refundableQuantity: 1 },
        { handle: "extra-donation", productId: "gid://shopify/Product/42", productType: "Donation", refundableQuantity: 1 },
      ],
    }),
  ]);
  assert.equal(summary.ordersFound, 1);
  assert.equal(summary.lineItemsFound, 2);
  assert.equal(summary.matchedPacks, 1);
  assert.deepEqual(summary.unmatchedHandles, ["extra-donation"]);
  assert.equal(JSON.stringify(summary).includes("Secret"), false);
  assert.equal(JSON.stringify(summary).includes("#1001"), false);
});
