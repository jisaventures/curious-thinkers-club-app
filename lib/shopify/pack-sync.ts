import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchShopifyProduct, fetchShopifyProducts, adminApiConfigured } from "@/lib/shopify/admin-api";
import {
  isPackType,
  matchCatalogPack,
  packDraft,
  packTypeConfigFromEnv,
  productGid,
  unlockLines,
  type CatalogPack,
  type PackDraft,
  type ShopifyProduct,
  type UnlockLine,
} from "@/lib/shopify/pack-link";
import { publicDbError } from "@/lib/shopify/session-store";

type DbPack = CatalogPack & { published?: boolean };

function shopFields(draft: PackDraft) {
  return {
    slug: draft.slug,
    title: draft.title,
    shopify_product_id: draft.shopify_product_id,
    shopify_handle: draft.shopify_handle,
    shopify_image_url: draft.shopify_image_url,
    shopify_status: draft.shopify_status,
    published: draft.published,
    free: draft.free,
  };
}

function rowFromDraft(draft: PackDraft) {
  return {
    ...shopFields(draft),
    theme: draft.theme,
    age_min: draft.age_min,
    age_max: draft.age_max,
    duration_minutes: draft.duration_minutes,
    duration_label: draft.duration_label,
    blurb: draft.blurb,
    cover_tone: draft.cover_tone,
    price_pence: draft.price_pence,
    step_count: draft.step_count,
  };
}

export async function loadCatalog(): Promise<DbPack[]> {
  const admin = createAdminClient();
  const selected = await admin.from("packs").select("id, slug, title, shopify_product_id, shopify_handle, published");
  if (selected.error) throw new Error(selected.error.code || "packs");
  return (selected.data ?? []) as DbPack[];
}

export async function savePack(product: ShopifyProduct) {
  const config = packTypeConfigFromEnv();
  const draft = packDraft(product, config);
  const admin = createAdminClient();
  if (!draft) {
    const gid = productGid(product.id);
    if (!gid) return { saved: false as const, packId: null };
    const hidden = await admin.from("packs").update({ published: false, shopify_status: product.status }).eq("shopify_product_id", gid);
    if (hidden.error) console.warn("[packs] hide non-pack failed", publicDbError(hidden.error));
    return { saved: false as const, packId: null };
  }
  const catalog = await loadCatalog();
  const existing = matchCatalogPack({ productId: draft.shopify_product_id, handle: draft.shopify_handle }, catalog);
  if (existing) {
    const updated = await admin.from("packs").update(shopFields(draft)).eq("id", existing.pack.id).select("id");
    if (updated.error) {
      console.warn("[packs] product update failed", publicDbError(updated.error));
      return { saved: false as const, packId: existing.pack.id };
    }
    return { saved: true as const, packId: existing.pack.id };
  }
  const inserted = await admin.from("packs").insert(rowFromDraft(draft)).select("id");
  if (inserted.error?.code === "23505") {
    const again = await admin.from("packs").update(rowFromDraft(draft)).eq("slug", draft.slug).select("id");
    if (again.error) console.warn("[packs] product attach failed", publicDbError(again.error));
    return { saved: !again.error, packId: again.data?.[0]?.id ?? null };
  }
  if (inserted.error) {
    console.warn("[packs] product insert failed", publicDbError(inserted.error));
    return { saved: false as const, packId: null };
  }
  return { saved: true as const, packId: inserted.data?.[0]?.id ?? null };
}

export async function unpublishPack(productId: string) {
  const admin = createAdminClient();
  const updated = await admin.from("packs").update({ published: false, shopify_status: "deleted" }).eq("shopify_product_id", productGid(productId));
  if (updated.error) console.warn("[packs] product delete failed", publicDbError(updated.error));
}

export async function syncAllShopifyPacks() {
  if (!adminApiConfigured()) return { ok: false as const, code: "admin_api_unconfigured", count: 0 };
  const products = await fetchShopifyProducts();
  let count = 0;
  for (const product of products) {
    const saved = await savePack(product);
    if (saved.saved) count += 1;
  }
  return { ok: true as const, code: null, count };
}

export async function ensurePacksForLines(lines: UnlockLine[]) {
  const config = packTypeConfigFromEnv();
  let catalog = await loadCatalog();
  for (const line of lines) {
    const known = matchCatalogPack(line, catalog);
    if (known?.by !== "title" && known) continue;
    if (known?.by === "title") console.warn("[packs] title match", { productId: line.productId, handle: line.handle });
    if (!line.productId || !adminApiConfigured()) continue;
    if (line.productType && !isPackType(line.productType, config)) continue;
    try {
      const product = await fetchShopifyProduct(line.productId);
      if (!product) continue;
      await savePack(product);
      catalog = await loadCatalog();
    } catch (error) {
      console.warn("[packs] product fetch failed", { code: error instanceof Error ? error.message : "admin_api" });
    }
  }
  return catalog;
}

export function grantsForLines(lines: UnlockLine[], catalog: CatalogPack[]) {
  const grants: Array<{ packId: string; orderName: string; ownedSince: string | null; handle: string; productId: string }> = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const matched = matchCatalogPack(line, catalog);
    if (!matched) continue;
    if (matched.by === "title") console.warn("[packs] title match", { productId: line.productId, handle: line.handle });
    if (seen.has(matched.pack.id)) continue;
    seen.add(matched.pack.id);
    grants.push({
      packId: matched.pack.id,
      orderName: line.orderName,
      ownedSince: line.ownedSince,
      handle: matched.pack.shopify_handle || matched.pack.slug,
      productId: matched.pack.shopify_product_id || line.productId || "",
    });
  }
  return grants;
}

export { unlockLines };
