import "server-only";
import { firstNameFromShopAccount } from "@/lib/auth/shopify";
import { currentAuthUser } from "@/lib/supabase/current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { loadCustomerBasics, loadCustomerOrders, refreshAccessToken, ShopifyAuthError, type ShopCustomer, type TokenSet } from "@/lib/shopify/customer-api";
import { packByHandle } from "@/lib/shopify/catalog";
import { pickFirstName } from "@/lib/shopify/name";
import { mapOwnedPacks, mapProcessingPacks } from "@/lib/shopify/ownership";
import { openJson, sealJson } from "@/lib/shopify/seal";
import { startTimer } from "@/lib/timing";

const SYNC_GAP_MS = 5 * 60 * 1000;

type StoredSession = {
  account_id: string;
  customer_gid: string;
  shopify_sub: string;
  access_token: string;
  access_expires_at: string;
  refresh_token: string;
  id_token: string;
  synced_at: string | null;
  profile_synced_at?: string | null;
};

function secret() {
  return shopifyCustomerEnv().sessionSecret;
}

function chosenName(customer: ShopCustomer, existingName: string | null | undefined) {
  return pickFirstName(customer) ?? firstNameFromShopAccount(existingName) ?? "Friend";
}

export async function existingShopSession() {
  const supabase = await createClient();
  const user = await currentAuthUser(supabase);
  if (!user) return null;
  const admin = createAdminClient();
  const [shop, account] = await Promise.all([
    admin.from("shopify_customer_sessions").select("account_id").eq("account_id", user.id).maybeSingle(),
    admin.from("accounts").select("is_adult_confirmed").eq("id", user.id).maybeSingle(),
  ]);
  if (!shop.data) return null;
  return { accountId: user.id, adult: Boolean(account.data?.is_adult_confirmed) };
}

export async function establishShopSession(input: { tokens: TokenSet; sub: string; email: string }) {
  const customer = await loadCustomerBasics(input.tokens.accessToken);
  const customerGid = customer.id;
  const admin = createAdminClient();
  const { data: existing } = await admin.from("accounts").select("id, email, display_name, is_adult_confirmed").eq("shopify_customer_id", customerGid).maybeSingle();
  let accountId = existing?.id as string | undefined;
  const email = (customer.emailAddress?.emailAddress || input.email).trim().toLowerCase();
  let adult = Boolean(existing?.is_adult_confirmed);
  const displayName = chosenName(customer, existing?.display_name);

  if (!accountId) {
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (created.error || !created.data.user) {
      const { data: byEmail } = await admin.from("accounts").select("id, display_name, is_adult_confirmed").eq("email", email).maybeSingle();
      if (!byEmail?.id) throw new ShopifyAuthError("We couldn't open your club account.", "account");
      accountId = byEmail.id;
      adult = Boolean(byEmail.is_adult_confirmed);
    } else {
      accountId = created.data.user.id;
    }
  } else if (existing?.email && existing.email.toLowerCase() !== email) {
    await admin.auth.admin.updateUserById(accountId, { email, email_confirm: true });
  }
  if (!accountId) throw new ShopifyAuthError("We couldn't open your club account.", "account");

  const [updated] = await Promise.all([
    admin.from("accounts").update({ email, display_name: displayName, shopify_customer_id: customerGid }).eq("id", accountId),
    saveTokens(accountId, customerGid, input.sub, input.tokens),
  ]);
  if (updated.error) console.warn(`Shopify account save failed (${updated.error.code ?? "error"}).`);
  await admin.from("shopify_customer_sessions").update({ profile_synced_at: new Date().toISOString() }).eq("account_id", accountId);

  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data.properties?.hashed_token;
  if (!tokenHash) throw new ShopifyAuthError("We couldn't open your club account.", "session");
  const supabase = await createClient();
  const verified = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verified.error) throw new ShopifyAuthError("We couldn't open your club account.", "session");
  return { accountId, adult };
}

const PROFILE_GAP_MS = 10 * 60 * 1000;

export async function refreshShopProfile(accountId: string, options: { maxAgeMs?: number } = {}) {
  const timer = startTimer("profile");
  const maxAge = options.maxAgeMs ?? PROFILE_GAP_MS;
  const admin = createAdminClient();
  const { data: session } = await admin.from("shopify_customer_sessions").select("profile_synced_at").eq("account_id", accountId).maybeSingle();
  const synced = session?.profile_synced_at ? Date.parse(session.profile_synced_at) : 0;
  if (synced && Date.now() - synced < maxAge) {
    timer.mark("fresh");
    timer.done();
    return { refreshed: false as const };
  }
  const { accessToken } = await accessTokenFor(accountId);
  timer.mark("token");
  const customer = await loadCustomerBasics(accessToken);
  timer.mark("shopify");
  const { data: account } = await admin.from("accounts").select("display_name, email").eq("id", accountId).maybeSingle();
  const displayName = chosenName(customer, account?.display_name);
  const email = customer.emailAddress?.emailAddress?.trim().toLowerCase() ?? "";
  const updates: { display_name: string; email?: string; shopify_customer_id: string } = {
    display_name: displayName,
    shopify_customer_id: customer.id,
  };
  if (email && account?.email && account.email.toLowerCase() !== email) {
    await admin.auth.admin.updateUserById(accountId, { email, email_confirm: true });
    updates.email = email;
  }
  const updated = await admin.from("accounts").update(updates).eq("id", accountId);
  if (updated.error) console.warn(`Shopify name refresh failed (${updated.error.code ?? "error"}).`);
  await admin.from("shopify_customer_sessions").update({ profile_synced_at: new Date().toISOString() }).eq("account_id", accountId);
  timer.mark("save");
  timer.done();
  return { refreshed: true as const };
}

export async function syncOwnedPacks(accountId: string, accessToken: string, force = false) {
  const timer = startTimer("packs");
  const admin = createAdminClient();
  const { data: row } = await admin.from("shopify_customer_sessions").select("synced_at").eq("account_id", accountId).maybeSingle();
  const syncedAt = row?.synced_at ? Date.parse(row.synced_at) : 0;
  if (!force && syncedAt && Date.now() - syncedAt < SYNC_GAP_MS) {
    timer.mark("fresh");
    timer.done();
    return { refreshed: false as const };
  }

  let token = accessToken;
  try {
    const fresh = await accessTokenFor(accountId);
    token = fresh.accessToken;
  } catch (error) {
    if (error instanceof ShopifyAuthError && error.code === "invalid_token") throw error;
  }

  let orders;
  try {
    orders = (await loadCustomerOrders(token)).orders;
  } catch (error) {
    if (error instanceof ShopifyAuthError && error.code === "invalid_token") {
      const refreshed = await refreshStoredToken(accountId);
      orders = (await loadCustomerOrders(refreshed)).orders;
    } else if (error instanceof ShopifyAuthError && (error.code === "throttled" || error.code === "shop_unavailable")) {
      timer.done();
      return { refreshed: false as const };
    } else {
      throw error;
    }
  }
  timer.mark("orders");
  const result = await writeOwnedPacks(accountId, orders);
  timer.mark("save");
  timer.done();
  return result;
}

async function refreshStoredToken(accountId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("shopify_customer_sessions").select("*").eq("account_id", accountId).maybeSingle();
  const row = data as StoredSession | null;
  const refreshToken = row ? openJson<string>(row.refresh_token, secret()) : null;
  if (!row || !refreshToken) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  try {
    const next = await refreshAccessToken(refreshToken);
    await saveTokens(accountId, row.customer_gid, row.shopify_sub, next);
    return next.accessToken;
  } catch {
    await admin.from("shopify_customer_sessions").delete().eq("account_id", accountId);
    throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  }
}

async function writeOwnedPacks(accountId: string, orders: Awaited<ReturnType<typeof loadCustomerOrders>>["orders"]) {
  const admin = createAdminClient();
  const owned = mapOwnedPacks(orders, (message) => console.warn(message));
  const processing = new Set(mapProcessingPacks(orders));
  for (const handle of owned.map((pack) => pack.handle)) processing.delete(handle);
  const now = new Date().toISOString();
  const rows = [
    ...owned.map((pack) => ({
      account_id: accountId,
      handle: pack.handle,
      product_id: pack.productId,
      order_name: pack.orderName,
      owned_since: pack.ownedSince,
      status: "owned" as const,
      synced_at: now,
    })),
    ...[...processing].flatMap((handle) => {
      const pack = packByHandle(handle);
      if (!pack) return [];
      return [{ account_id: accountId, handle, product_id: pack.productId, order_name: null, owned_since: null, status: "processing" as const, synced_at: now }];
    }),
  ];
  const keep = new Set(rows.map((row) => row.handle));
  const [packsRes, existingRes] = await Promise.all([
    owned.length ? admin.from("packs").select("id, slug").in("slug", owned.map((pack) => pack.handle)) : Promise.resolve({ data: [] as Array<{ id: string; slug: string }> }),
    admin.from("shopify_owned_packs").select("handle").eq("account_id", accountId),
  ]);
  const stale = (existingRes.data ?? []).map((row) => row.handle).filter((handle) => !keep.has(handle));
  await Promise.all([
    rows.length ? admin.from("shopify_owned_packs").upsert(rows, { onConflict: "account_id,handle" }) : Promise.resolve(),
    stale.length ? admin.from("shopify_owned_packs").delete().eq("account_id", accountId).in("handle", stale) : Promise.resolve(),
    packsRes.data?.length
      ? admin.from("pack_ownership").upsert(
          packsRes.data.map((pack) => ({
            account_id: accountId,
            pack_id: pack.id,
            source: "shopify_webhook" as const,
            shopify_order_id: owned.find((item) => item.handle === pack.slug)?.orderName ?? null,
          })),
          { onConflict: "account_id,pack_id", ignoreDuplicates: true },
        )
      : Promise.resolve(),
  ]);
  await admin.from("shopify_customer_sessions").update({ synced_at: now }).eq("account_id", accountId);
  return { refreshed: true as const, count: owned.length };
}

export async function accessTokenFor(accountId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("shopify_customer_sessions").select("*").eq("account_id", accountId).maybeSingle();
  const row = data as StoredSession | null;
  if (!row) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  const expires = Date.parse(row.access_expires_at);
  const refreshToken = openJson<string>(row.refresh_token, secret());
  const accessToken = openJson<string>(row.access_token, secret());
  if (!refreshToken || !accessToken) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  if (expires - Date.now() > 60_000) {
    return { accessToken, idToken: openJson<string>(row.id_token, secret()) };
  }
  try {
    const next = await refreshAccessToken(refreshToken);
    await saveTokens(accountId, row.customer_gid, row.shopify_sub, next);
    return { accessToken: next.accessToken, idToken: next.idToken };
  } catch (error) {
    if (error instanceof ShopifyAuthError && (error.code === "invalid_grant" || error.code === "invalid_token" || error.code.startsWith("http_4"))) {
      await admin.from("shopify_customer_sessions").delete().eq("account_id", accountId);
      throw new ShopifyAuthError("Shop session expired.", "invalid_token");
    }
    throw error;
  }
}

export async function shopifyLogoutMaterial(accountId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("shopify_customer_sessions").select("refresh_token, id_token").eq("account_id", accountId).maybeSingle();
  const row = data as { refresh_token: string; id_token: string } | null;
  if (!row) return null;
  const refreshToken = openJson<string>(row.refresh_token, secret());
  const idToken = openJson<string>(row.id_token, secret());
  await admin.from("shopify_customer_sessions").delete().eq("account_id", accountId);
  return { refreshToken, idToken };
}

async function saveTokens(accountId: string, customerGid: string, sub: string, tokens: TokenSet) {
  const admin = createAdminClient();
  const seal = (value: string) => sealJson(value, secret());
  await admin.from("shopify_customer_sessions").upsert({
    account_id: accountId,
    customer_gid: customerGid,
    shopify_sub: sub,
    access_token: seal(tokens.accessToken),
    access_expires_at: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
    refresh_token: seal(tokens.refreshToken),
    id_token: seal(tokens.idToken),
    updated_at: new Date().toISOString(),
  });
}

