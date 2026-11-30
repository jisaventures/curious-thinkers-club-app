import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { firstNameFromShopAccount } from "@/lib/auth/shopify";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { loadCustomerBasics } from "@/lib/shopify/customer-api";
import { inspectShopName } from "@/lib/shopify/name";
import { accessTokenFor } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const { user, account } = await requireUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const admin = createAdminClient();
  const column = await admin.from("shopify_customer_sessions").select("profile_synced_at").eq("account_id", user.id).maybeSingle();
  const empty = {
    hasProfileFirstName: false,
    hasDefaultAddressFirstName: false,
    hasAddressFirstName: false,
    hasOrderBillingFirstName: false,
    hasOrderShippingFirstName: false,
    chosenSource: "none" as const,
    storedNameIsPlaceholder: !firstNameFromShopAccount(account?.display_name),
    profileSyncedAtColumnExists: column.error?.code !== "42703",
  };
  try {
    const { accessToken } = await accessTokenFor(user.id);
    const customer = await loadCustomerBasics(accessToken);
    const inspected = inspectShopName({
      firstName: customer.firstName,
      displayName: customer.displayName,
      defaultAddress: customer.defaultAddress,
      addresses: customer.addresses?.nodes ?? [],
      orders: customer.orders?.nodes ?? [],
    });
    return NextResponse.json({ ...empty, ...inspected });
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : "shop";
    console.warn("[profile] debug read failed", { code });
    return NextResponse.json(empty);
  }
}
