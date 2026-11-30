import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { clubPackBanners } from "@/lib/club/banners";
import { dashboardOwnedPacks } from "@/lib/shopify/ownership";
import { loadCustomerOrders, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { groupOrders, summarizeOrders } from "@/lib/shopify/ownership";
import { publicDbError } from "@/lib/shopify/session-store";
import { accessTokenFor, syncOwnedPacks } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { CoverTone } from "@/lib/validators";

function codeOf(error: { code?: string } | null) {
  return error?.code ?? null;
}

export async function GET(request: Request) {
  const { user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const admin = createAdminClient();
  const supabase = await createClient();
  let tokenRefreshed = false;
  let ordersOk = false;
  let errorCodes: string[] = [];
  let orders: Awaited<ReturnType<typeof loadCustomerOrders>>["orders"] = [];
  let ownershipWriteError: { code: string; message: string } | null = null;

  try {
    const token = await accessTokenFor(user.id);
    tokenRefreshed = token.refreshed;
    if (refresh) {
      const synced = await syncOwnedPacks(user.id, token.accessToken, true);
      ordersOk = synced.orders?.ok ?? false;
      errorCodes = synced.orders?.errorCodes ?? [];
      orders = synced.orders?.orders ?? [];
      ownershipWriteError = synced.ownershipWriteError ?? null;
    } else {
      const loaded = await loadCustomerOrders(token.accessToken);
      ordersOk = loaded.ok;
      errorCodes = loaded.errorCodes;
      orders = loaded.orders;
    }
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : "orders";
    ordersOk = false;
    errorCodes = [code];
    console.warn("[packs] debug failed", { code });
  }

  const [counted, ownershipRes, shopRes, packsRes, stepsRes, childrenRes] = await Promise.all([
    admin.from("shopify_owned_packs").select("handle", { count: "exact", head: true }).eq("account_id", user.id),
    supabase.from("pack_ownership").select("pack_id, granted_at").eq("account_id", user.id),
    supabase.from("shopify_owned_packs").select("handle, product_id, owned_since").eq("account_id", user.id),
    supabase.from("packs").select("id, slug, title, blurb, duration_label, age_min, age_max, page_count, cover_tone, step_count, shopify_product_id, shopify_handle"),
    supabase.from("steps").select("id, pack_id, position, title"),
    supabase.from("children").select("id").eq("account_id", user.id),
  ]);
  if (counted.error && !ownershipWriteError) ownershipWriteError = publicDbError(counted.error);
  const packs = packsRes.data ?? [];
  const linked = dashboardOwnedPacks({
    ownership: ownershipRes.data ?? [],
    shopPacks: shopRes.data ?? [],
    packs: packs.map((pack) => ({
      id: pack.id,
      slug: pack.slug,
      title: pack.title,
      shopify_product_id: pack.shopify_product_id,
      shopify_handle: pack.shopify_handle,
    })),
  });
  const banners = clubPackBanners({
    packs: packs.map((pack) => ({
      ...pack,
      cover_tone: pack.cover_tone as CoverTone,
    })),
    steps: stepsRes.data ?? [],
    owned: linked,
    progress: [],
    childIds: (childrenRes.data ?? []).map((child) => child.id),
  });
  const summary = summarizeOrders(orders);
  return NextResponse.json({
    ordersQuery: { ok: ordersOk, errorCodes },
    ordersFound: summary.ordersFound,
    lineItemsFound: summary.lineItemsFound,
    matchedPacks: summary.matchedPacks,
    unmatchedHandles: summary.unmatchedHandles,
    unmatchedProductIds: summary.unmatchedProductIds,
    ownershipWriteError,
    ownedPacksCount: counted.count ?? 0,
    tokenRefreshed,
    dashboardOwnedPacksCount: linked.length,
    bannerState: banners[0]?.state ?? "empty",
    myGroupOrdersCount: groupOrders(orders).length,
    readErrors: {
      pack_ownership: codeOf(ownershipRes.error),
      shopify_owned_packs: codeOf(shopRes.error),
      packs: codeOf(packsRes.error),
      steps: codeOf(stepsRes.error),
      children: codeOf(childrenRes.error),
    },
  });
}
