import { NextResponse } from "next/server";
import { requireAdult } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { demoDb } from "@/lib/demo/store";
import { shopUrl } from "@/lib/env";
import { loadCustomerOrders, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { groupOrders } from "@/lib/shopify/ownership";
import { accessTokenFor } from "@/lib/shopify/sync-account";

export async function GET() {
  const { user, account } = await requireAdult();
  if (!user || !account) return NextResponse.json({ orders: [] }, { status: 401 });

  const shop = shopUrl().replace(/\/$/, "");
  if (isDemoMode()) {
    const orders = demoDb()
      .orders.filter((order) => order.account_id === account.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((order) => ({
        id: order.id,
        name: order.name,
        createdAt: order.created_at,
        status: order.financial_status,
        packs: order.items.map((item) => item.title),
      }));
    return NextResponse.json({ orders, shopAccountUrl: `${shop}/account` });
  }

  try {
    const { accessToken } = await accessTokenFor(account.id);
    const loaded = await loadCustomerOrders(accessToken);
    return NextResponse.json({
      orders: groupOrders(loaded.orders),
      ordersQuery: { ok: loaded.ok, errorCodes: loaded.errorCodes },
      shopAccountUrl: `${shop}/account`,
    });
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : "orders";
    console.warn("[packs] group orders failed", { code });
    return NextResponse.json({
      orders: [],
      ordersQuery: { ok: false, errorCodes: [code] },
      shopAccountUrl: `${shop}/account`,
      signInUrl: code === "invalid_token" ? "/auth/shopify/login?force=1&returnTo=/club/group" : null,
    });
  }
}
