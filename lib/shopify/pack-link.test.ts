import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { clubPackBanners } from "../club/banners.ts";
import { dashboardOwnedPacks } from "./pack-link.ts";
import { verifyShopifyHmac } from "./hmac.ts";
import {
  isPackType,
  matchCatalogPack,
  packDraft,
  productGid,
  unlockLines,
  upsertPackRow,
  type PackTypeConfig,
} from "./pack-link.ts";

const config: PackTypeConfig = {
  packTypes: ["Questbook"],
  blockedTypes: ["Donation", "Printed Workbook"],
  match: "Questbook",
};

const freeId = "gid://shopify/Product/16749174817159";

test("a brand-new quest product is created and shown as owned with no steps", () => {
  const product = {
    id: "gid://shopify/Product/555",
    handle: "brand-new-quest",
    title: "Brand New Questbook",
    productType: "Questbook",
    status: "active",
    imageUrl: null,
  };
  const draft = packDraft(product, config);
  assert.ok(draft);
  assert.equal(draft.title, "Brand New");
  assert.equal(draft.slug, "brand-new-quest");
  const rows = upsertPackRow([], draft, "pack-new");
  const lines = unlockLines([{
    name: "#2001",
    processedAt: "2026-04-01T00:00:00.000Z",
    cancelledAt: null,
    financialStatus: "PAID",
    totalAmount: "8.99",
    lineItems: [{ productId: product.id, handle: product.handle, title: product.title, productType: product.productType, refundableQuantity: 1 }],
  }], config);
  assert.equal(matchCatalogPack(lines[0], rows)?.pack.id, "pack-new");
  const owned = dashboardOwnedPacks({
    ownership: [{ pack_id: "pack-new", granted_at: "2026-04-01T00:00:00.000Z" }],
    shopPacks: [],
    packs: rows,
  });
  const banners = clubPackBanners({
    packs: [{ id: "pack-new", slug: draft.slug, title: draft.title, cover_tone: "bottle", step_count: 0 }],
    steps: [],
    owned,
    progress: [],
    childIds: ["child-1"],
  });
  assert.equal(banners[0]?.state, "start");
  assert.equal(banners[0]?.nextStep, "Content coming soon");
  assert.equal(banners.length, 1);
});

test("a £0 Free Mini Quest order unlocks and a donation or workbook does not", () => {
  assert.equal(isPackType("Free Questbook", config), true);
  assert.equal(isPackType("Donation", config), false);
  assert.equal(isPackType("Printed Workbook", config), false);
  assert.equal(packDraft({ id: freeId, handle: "tip", title: "Tip", productType: "Donation", status: "active", imageUrl: null }, config), null);
  assert.equal(packDraft({ id: "gid://shopify/Product/2", handle: "workbook", title: "Workbook", productType: "Printed Workbook", status: "active", imageUrl: null }, config), null);
  const lines = unlockLines([{
    name: "#CTC-1002",
    processedAt: "2026-04-02T00:00:00.000Z",
    cancelledAt: null,
    financialStatus: "PAID",
    totalAmount: "0.00",
    lineItems: [
      { productId: freeId, handle: "free-mini-quest", title: "Free Mini Quest", productType: "Free Questbook", refundableQuantity: 1 },
      { productId: "gid://shopify/Product/9", handle: "extra-donation", title: "Donation", productType: "Donation", refundableQuantity: 1 },
      { productId: "gid://shopify/Product/8", handle: "printed-a4-workbook", title: "Printed workbook", productType: "Printed Workbook", refundableQuantity: 1 },
    ],
  }], config);
  assert.deepEqual(lines.map((line) => line.handle), ["free-mini-quest"]);
});

test("a renamed handle still matches the same product id", () => {
  const gid = productGid(16749174817159);
  const rows = upsertPackRow(
    [{ id: "pack-free", slug: "free-mini-quest", title: "Free Mini Quest", shopify_product_id: gid, shopify_handle: "free-mini-quest" }],
    packDraft({ id: gid, handle: "free-mini-quest-v2", title: "Free Mini Quest", productType: "Free Questbook", status: "active", imageUrl: null }, config)!,
    "ignored",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.shopify_handle, "free-mini-quest-v2");
  assert.equal(matchCatalogPack({ productId: "16749174817159", handle: "something-else" }, rows)?.by, "id");
  assert.equal(matchCatalogPack({ productId: "16749174817159", handle: "something-else" }, rows)?.pack.id, "pack-free");
});

test("a product webhook rejects a bad signature", () => {
  const secret = "shpss_test_secret";
  const body = JSON.stringify({ id: 16749174817159, handle: "free-mini-quest", title: "Free Mini Quest", product_type: "Free Questbook" });
  const header = createHmac("sha256", secret).update(body, "utf8").digest("base64");
  assert.equal(verifyShopifyHmac(body, header, secret), true);
  assert.equal(verifyShopifyHmac(body + "x", header, secret), false);
  assert.equal(verifyShopifyHmac(body, header, "other-secret"), false);
});
