import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { loadCustomerOrders, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { summarizeOrders } from "@/lib/shopify/ownership";
import { publicDbError } from "@/lib/shopify/session-store";
import { accessTokenFor, syncOwnedPacks } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  const { user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const admin = createAdminClient();
  let ordersOk = false;
  let errorCodes: string[] = [];
  let orders: Awaited<ReturnType<typeof loadCustomerOrders>>["orders"] = [];
  let ownershipWriteError: { code: string; message: string } | null = null;

  try {
    const { accessToken } = await accessTokenFor(user.id);
    if (refresh) {
      const synced = await syncOwnedPacks(user.id, accessToken, true);
      ordersOk = synced.orders?.ok ?? false;
      errorCodes = synced.orders?.errorCodes ?? [];
      orders = synced.orders?.orders ?? [];
      ownershipWriteError = synced.ownershipWriteError ?? null;
    } else {
      const loaded = await loadCustomerOrders(accessToken);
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

  const counted = await admin.from("shopify_owned_packs").select("handle", { count: "exact", head: true }).eq("account_id", user.id);
  if (counted.error && !ownershipWriteError) ownershipWriteError = publicDbError(counted.error);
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
  });
}
