import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { firstNameFromShopAccount } from "@/lib/auth/shopify";
import { applyNameFallbacks, loadCustomerCore, loadCustomerNameFallbacks, ShopifyAuthError, type ShopCustomer } from "@/lib/shopify/customer-api";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyGraphqlApi } from "@/lib/shopify/discovery";
import { inspectShopName } from "@/lib/shopify/name";
import { isMissingColumn, parseSessionWriteError, SHOP_SESSION_ERROR_COOKIE } from "@/lib/shopify/session-store";
import { accessTokenFor, loadDebugSession, needsRelink, refreshShopProfile } from "@/lib/shopify/sync-account";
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
  const jar = await cookies();
  const endpoint = await shopifyGraphqlApi();
  const debugSession = await loadDebugSession(user.id, parseSessionWriteError(jar.get(SHOP_SESSION_ERROR_COOKIE)?.value));
  const session = debugSession.row;
  const relink = await needsRelink(user.id).catch(() => true);
  const expiresAt = typeof session?.access_expires_at === "string" ? session.access_expires_at : "";
  const tokenWasExpired = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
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
  let storedGid = typeof session?.customer_gid === "string" ? session.customer_gid : "";
  const storedShopId = typeof session?.shop_id === "string" ? session.shop_id : "";
  let storedDisplayName = account?.display_name ?? null;
  let accountCustomerGid = account?.shopify_customer_id ?? null;
  const [profileSyncedAtColumnExists, shopIdColumnExists] = await Promise.all([
    columnExists(admin, "profile_synced_at", session),
    columnExists(admin, "shop_id", session),
  ]);
  const body = {
    sessionRowExists: debugSession.sessionRowExists,
    tokenOk,
    tokenWasExpired,
    tokenRefreshOk,
    tokenErrorCode,
    apiVersion: endpoint.version,
    shopIdMatches: endpoint.url.includes(`/${shopId}/`) && storedShopId === shopId,
    customerGidMatchesAccount: Boolean(gid) && gid === storedGid && gid === accountCustomerGid,
    coreQuery,
    fallbackQuery,
    ...inspected,
    storedNameIsPlaceholder: !firstNameFromShopAccount(storedDisplayName),
    profileSyncedAtColumnExists,
    shopIdColumnExists,
    needsRelink: relink,
    sessionWriteError: debugSession.sessionWriteError,
  };

  let payload: typeof body & { saved?: boolean } = body;
  if (new URL(request.url).searchParams.get("refresh") === "1") {
    let saved = false;
    try {
      const result = await refreshShopProfile(user.id, { maxAgeMs: 0 });
      saved = result.refreshed;
    } catch (error) {
      const code = error instanceof ShopifyAuthError ? error.code : "refresh";
      console.warn("[profile] debug refresh failed", { code });
    }
    const [freshAccount, freshSession] = await Promise.all([
      admin.from("accounts").select("display_name, shopify_customer_id").eq("id", user.id).maybeSingle(),
      admin.from("shopify_customer_sessions").select("customer_gid").eq("account_id", user.id).maybeSingle(),
    ]);
    if (freshAccount.data) {
      storedDisplayName = freshAccount.data.display_name;
      accountCustomerGid = freshAccount.data.shopify_customer_id;
    }
    if (typeof freshSession.data?.customer_gid === "string") storedGid = freshSession.data.customer_gid;
    const relinkAfter = await needsRelink(user.id).catch(() => relink);
    payload = {
      ...body,
      saved,
      storedNameIsPlaceholder: !firstNameFromShopAccount(storedDisplayName),
      customerGidMatchesAccount: Boolean(gid) && gid === storedGid && gid === accountCustomerGid,
      needsRelink: relinkAfter,
    };
  }
  const response = NextResponse.json(payload);
  if (debugSession.sessionRowExists) response.cookies.set(SHOP_SESSION_ERROR_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

async function columnExists(admin: ReturnType<typeof createAdminClient>, column: "shop_id" | "profile_synced_at", row: Record<string, unknown> | null) {
  if (row && Object.prototype.hasOwnProperty.call(row, column)) return true;
  const probed = await admin.from("shopify_customer_sessions").select(column).limit(1);
  return !isMissingColumn(probed.error ? { code: probed.error.code, message: probed.error.message } : null, column);
}
