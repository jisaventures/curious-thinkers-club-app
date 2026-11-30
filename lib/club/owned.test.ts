import assert from "node:assert/strict";
import test from "node:test";
import { clubPackBanners } from "./banners.ts";
import type { ShopOrder } from "../shopify/ownership.ts";
import { dashboardOwnedPacks, groupOrders } from "../shopify/pack-link.ts";

const pirate = "gid://shopify/Product/16749176979847";

test("the dashboard shows a shop pack matched by product id, then handle", () => {
  const before = dashboardOwnedPacks({
    ownership: [],
    shopPacks: [],
    packs: [{ id: "pack-1", slug: "free-mini-quest", title: "Free Mini Quest", shopify_product_id: null, shopify_handle: "free-mini-quest" }],
  });
  assert.equal(before.length, 0);
  const byId = dashboardOwnedPacks({
    ownership: [],
    shopPacks: [{ handle: "renamed-handle", product_id: pirate, owned_since: "2026-03-01T00:00:00.000Z" }],
    packs: [{ id: "pack-1", slug: "free-mini-quest", title: "Free Mini Quest", shopify_product_id: pirate, shopify_handle: "free-mini-quest" }],
  });
  assert.deepEqual(byId, [{ pack_id: "pack-1", granted_at: "2026-03-01T00:00:00.000Z" }]);
  const byHandle = dashboardOwnedPacks({
    ownership: [],
    shopPacks: [{ handle: "free-mini-quest", product_id: null, owned_since: "2026-03-02T00:00:00.000Z" }],
    packs: [{ id: "pack-2", slug: "other", title: "Other", shopify_product_id: null, shopify_handle: "free-mini-quest" }],
  });
  assert.equal(byHandle[0]?.pack_id, "pack-2");
});

test("the banner changes from empty to start when the pack becomes owned", () => {
  const pack = {
    id: "pack-1",
    slug: "be-a-pirate-for-the-day",
    title: "Be a pirate for the day",
    blurb: "Maps",
    duration_label: "2 hours",
    age_min: 4,
    age_max: 8,
    page_count: 12,
    cover_tone: "bottle" as const,
    step_count: 0,
  };
  assert.equal(clubPackBanners({ packs: [pack], steps: [], owned: [], progress: [], childIds: ["child-1"] }).length, 0);
  const banners = clubPackBanners({
    packs: [pack],
    steps: [],
    owned: [{ pack_id: "pack-1", granted_at: "2026-03-01T00:00:00.000Z" }],
    progress: [],
    childIds: ["child-1"],
  });
  assert.equal(banners[0]?.state, "start");
  assert.equal(banners[0]?.title, "Be a pirate for the day");
  assert.equal(banners[0]?.nextStep, "Content coming soon");
});

test("My Group lists order number, date, packs and status without an email", () => {
  const order: ShopOrder = {
    name: "#1042",
    processedAt: "2026-03-02T00:00:00.000Z",
    cancelledAt: null,
    financialStatus: "PAID",
    lineItems: [{ title: "Pirate Adventure", productId: pirate, productType: null, refundableQuantity: null }],
  };
  const listed = groupOrders([order]);
  assert.deepEqual(listed, [{
    id: "#1042",
    name: "#1042",
    createdAt: "2026-03-02T00:00:00.000Z",
    status: "paid",
    packs: ["Pirate Adventure"],
  }]);
  assert.equal(JSON.stringify(listed).toLowerCase().includes("email"), false);
  assert.equal(JSON.stringify(listed).includes("@"), false);
});
