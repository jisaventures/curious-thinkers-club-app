import assert from "node:assert/strict";
import test from "node:test";
import { clubPackBanners } from "./banners.ts";
import { dashboardOwnedPacks, groupOrders, type ShopOrder } from "../shopify/ownership.ts";

const pirate = "gid://shopify/Product/16749176979847";

test("the dashboard shows a shop pack that is stored by handle, not only by pack_ownership", () => {
  const before = dashboardOwnedPacks({
    ownership: [],
    shopPacks: [],
    packs: [{ id: "pack-1", slug: "be-a-pirate-for-the-day", title: "Be a pirate for the day", shopify_product_id: null }],
  });
  assert.equal(before.length, 0);
  const after = dashboardOwnedPacks({
    ownership: [],
    shopPacks: [{ handle: "pirate-adventure", product_id: pirate, owned_since: "2026-03-01T00:00:00.000Z" }],
    packs: [{ id: "pack-1", slug: "be-a-pirate-for-the-day", title: "Be a pirate for the day", shopify_product_id: null }],
  });
  assert.deepEqual(after, [{ pack_id: "pack-1", granted_at: "2026-03-01T00:00:00.000Z" }]);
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
