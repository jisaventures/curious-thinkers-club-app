import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { firstNameFromShopAccount } from "@/lib/auth/shopify";
import { applyNameFallbacks, loadCustomerCore, loadCustomerNameFallbacks, ShopifyAuthError, type ShopCustomer } from "@/lib/shopify/customer-api";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyGraphqlApi } from "@/lib/shopify/discovery";
import { inspectShopName } from "@/lib/shopify/name";
import { accessTokenFor, needsRelink, refreshShopProfile } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";

type QueryReport = { ok: boolean; httpStatus: number; errorCodes: string[]; errorPaths: string[] };

function reportFrom(ok: boolean, httpStatus: number, errors: Array<{ code: string; path: string }>): QueryReport {
  return { ok, httpStatus, errorCodes: errors.map((error) => error.code), errorPaths: errors.map((error) => error.path) };
}

export async function GET(request: Request) {
  const { user, account } = await requireUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const admin = createAdminClient();
  const shopId = shopifyCustomerEnv().shopId;
  const [sessionRes, endpoint, relink] = await Promise.all([
    admin.from("shopify_customer_sessions").select("shop_id, customer_gid, access_expires_at, profile_synced_at").eq("account_id", user.id).maybeSingle(),
    shopifyGraphqlApi(),
    needsRelink(user.id).catch(() => true),
  ]);
  const session = sessionRes.data;
  const tokenWasExpired = Boolean(session?.access_expires_at && Date.parse(session.access_expires_at) <= Date.now());
  let tokenOk = false;
  let tokenRefreshOk: boolean | null = tokenWasExpired ? false : null;
  let tokenErrorCode: string | null = null;
  let accessToken = "";
  try {
    const token = await accessTokenFor(user.id);
    accessToken = token.accessToken;
    tokenOk = true;
    if (tokenWasExpired) tokenRefreshOk = true;
  } catch (error) {
    tokenOk = false;
    tokenErrorCode = error instanceof ShopifyAuthError ? error.code : "token";
    if (tokenWasExpired) tokenRefreshOk = false;
  }

  let coreQuery = reportFrom(false, 0, []);
  let fallbackQuery = reportFrom(false, 0, []);
  let customer: ShopCustomer | null = null;
  if (accessToken) {
    try {
      const core = await loadCustomerCore(accessToken);
      coreQuery = reportFrom(true, core.httpStatus, core.errors);
      customer = core.customer;
    } catch (error) {
      const code = error instanceof ShopifyAuthError ? error.code : "graphql";
      coreQuery = reportFrom(false, code === "invalid_token" ? 401 : 0, [{ code, path: "customer" }]);
    }
    const fallback = await loadCustomerNameFallbacks(accessToken);
    fallbackQuery = reportFrom(fallback.ok, fallback.httpStatus, fallback.errors);
    if (customer) customer = applyNameFallbacks(customer, fallback.ok ? fallback.customer : null);
  }

  const inspected = customer
    ? inspectShopName({
        firstName: customer.firstName,
        displayName: customer.displayName,
        defaultAddress: customer.defaultAddress,
        addresses: customer.addresses?.nodes ?? [],
        orders: customer.orders?.nodes ?? [],
      })
    : {
        hasProfileFirstName: false,
        hasDefaultAddressFirstName: false,
        hasAddressFirstName: false,
        hasOrderBillingFirstName: false,
        hasOrderShippingFirstName: false,
        chosenSource: "none" as const,
      };
  const gid = customer?.id ?? "";
  const body = {
    sessionRowExists: Boolean(session),
    tokenOk,
    tokenWasExpired,
    tokenRefreshOk,
    tokenErrorCode,
    apiVersion: endpoint.version,
    shopIdMatches: endpoint.url.includes(`/${shopId}/`) && session?.shop_id === shopId,
    customerGidMatchesAccount: Boolean(gid) && gid === session?.customer_gid && gid === account?.shopify_customer_id,
    coreQuery,
    fallbackQuery,
    ...inspected,
    storedNameIsPlaceholder: !firstNameFromShopAccount(account?.display_name),
    profileSyncedAtColumnExists: sessionRes.error?.code !== "42703",
    needsRelink: relink,
  };

  if (new URL(request.url).searchParams.get("refresh") === "1") {
    let saved = false;
    try {
      const result = await refreshShopProfile(user.id, { maxAgeMs: 0 });
      saved = result.refreshed;
    } catch (error) {
      const code = error instanceof ShopifyAuthError ? error.code : "refresh";
      console.warn("[profile] debug refresh failed", { code });
    }
    return NextResponse.json({ ...body, saved });
  }
  return NextResponse.json(body);
}
