import "server-only";
import { currentAuthUser } from "@/lib/supabase/current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { applyNameFallbacks, loadCustomerCore, loadCustomerNameFallbacks, loadCustomerOrders, refreshAccessToken, ShopifyAuthError, type ShopCustomer, type TokenSet } from "@/lib/shopify/customer-api";
import { packByHandle } from "@/lib/shopify/catalog";
import { nameSavePlan, pickFirstName, type ShopName } from "@/lib/shopify/name";
import { catalogPackId, mapOwnedPacks, mapProcessingPacks, type CatalogPackRow } from "@/lib/shopify/ownership";
import { shopSignInRequired, tokenNeedsRefresh } from "@/lib/shopify/token";
import { openJson, sealJson } from "@/lib/shopify/seal";
import { isMissingColumn, persistShopSession, publicDbError, readDebugSession, type SessionStore, type SessionWriteError } from "@/lib/shopify/session-store";
import { createClient, type PendingAuthCookie } from "@/lib/supabase/server";
import { startTimer } from "@/lib/timing";

const SYNC_GAP_MS = 60 * 1000;
const PROFILE_GAP_MS = 10 * 60 * 1000;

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

const profileColumnMissing = { current: false };
const profileAttempts = new Map<string, number>();

function shopName(customer: ShopCustomer): ShopName {
  return {
    firstName: customer.firstName,
    displayName: customer.displayName,
    defaultAddress: customer.defaultAddress,
    addresses: customer.addresses?.nodes ?? [],
    orders: customer.orders?.nodes ?? [],
  };
}

function logDb(step: string, error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const safe = publicDbError(error);
  console.warn(`[profile] ${step} failed`, safe);
  if (isMissingColumn(error, "profile_synced_at")) {
    profileColumnMissing.current = true;
    console.warn("[profile] profile_synced_at column missing – run: npx supabase db push --remote=ylbduijhhshlxcyfltlj");
  }
  return true;
}

function recentlyTried(accountId: string) {
  const last = profileAttempts.get(accountId) ?? 0;
  if (Date.now() - last < PROFILE_GAP_MS) return true;
  profileAttempts.set(accountId, Date.now());
  return false;
}

const ACCOUNT_NAME = /^[A-Za-z][A-Za-z '\-]{0,39}$/;

function accountDisplayName(name: string | null) {
  return name && ACCOUNT_NAME.test(name) ? name : null;
}

async function ensureAccountRow(
  admin: ReturnType<typeof createAdminClient>,
  accountId: string,
  email: string,
  displayName: string | null,
  customerGid: string,
) {
  const safeName = accountDisplayName(displayName);
  const existing = await admin.from("accounts").select("id, is_adult_confirmed").eq("id", accountId).maybeSingle();
  logDb("accounts select", existing.error);
  if (!existing.data) {
    const inserted = await admin.from("accounts").insert({
      id: accountId,
      email,
      display_name: safeName ?? "Friend",
      role: "member",
      shopify_customer_id: null,
    }).select("id");
    logDb("accounts insert", inserted.error);
    if (inserted.error) return { accountId, email, adult: null as boolean | null, error: publicDbError(inserted.error) };
  } else if (safeName) {
    const named = await admin.from("accounts").update({ display_name: safeName }).eq("id", accountId);
    logDb("accounts name", named.error);
  }
  if (customerGid) await relinkAccountCustomer(admin, accountId, customerGid);
  if (email) {
    const emailed = await admin.from("accounts").update({ email }).eq("id", accountId);
    logDb("accounts email", emailed.error);
  }
  return { accountId, email, adult: existing.data ? Boolean(existing.data.is_adult_confirmed) : null, error: null };
}

function nameToStore(customer: ShopCustomer, existingName: string | null | undefined, adult: boolean) {
  const picked = pickFirstName(shopName(customer));
  const plan = nameSavePlan({
    pickedName: picked.name,
    pickedSource: picked.source,
    storedDisplayName: existingName,
    adult,
  });
  return { write: plan.writeName, name: plan.name, source: picked.source, changed: plan.writeName };
}

async function relinkAccountCustomer(admin: ReturnType<typeof createAdminClient>, accountId: string, customerGid: string) {
  const current = await admin.from("accounts").select("shopify_customer_id").eq("id", accountId).maybeSingle();
  logDb("accounts select", current.error);
  if (current.data?.shopify_customer_id !== customerGid) {
    let updated = await admin.from("accounts").update({ shopify_customer_id: customerGid }).eq("id", accountId);
    if (updated.error?.code === "23505") {
      const cleared = await admin.from("accounts").update({ shopify_customer_id: null }).eq("shopify_customer_id", customerGid).neq("id", accountId);
      logDb("accounts gid clear", cleared.error);
      updated = await admin.from("accounts").update({ shopify_customer_id: customerGid }).eq("id", accountId);
    }
    logDb("accounts gid relink", updated.error);
  }
  const session = await admin.from("shopify_customer_sessions").update({ customer_gid: customerGid }).eq("account_id", accountId);
  if (session.error?.code === "23505") {
    const removed = await admin.from("shopify_customer_sessions").delete().eq("customer_gid", customerGid).neq("account_id", accountId);
    logDb("session gid clear", removed.error);
    const retry = await admin.from("shopify_customer_sessions").update({ customer_gid: customerGid }).eq("account_id", accountId);
    logDb("session gid relink", retry.error);
    return;
  }
  logDb("session gid relink", session.error);
}

export async function needsRelink(accountId: string) {
  const admin = createAdminClient();
  const sessionRes = await admin.from("shopify_customer_sessions").select("account_id, customer_gid, shop_id").eq("account_id", accountId).maybeSingle();
  let row = sessionRes.data as { account_id?: string; customer_gid?: string; shop_id?: string | null } | null;
  if (sessionRes.error && isMissingColumn(sessionRes.error, "shop_id")) {
    const base = await admin.from("shopify_customer_sessions").select("account_id, customer_gid").eq("account_id", accountId).maybeSingle();
    logDb("session select", base.error);
    if (base.error) return false;
    row = base.data;
  } else if (sessionRes.error) {
    logDb("session select", sessionRes.error);
    return false;
  }
  if (!row?.account_id) return true;
  try {
    await accessTokenFor(accountId);
    return false;
  } catch (error) {
    if (error instanceof ShopifyAuthError && shopSignInRequired(error.code)) return true;
    return false;
  }
}

export async function existingShopSession() {
  const supabase = await createClient();
  const user = await currentAuthUser(supabase);
  if (!user) return null;
  if (await needsRelink(user.id)) return null;
  const admin = createAdminClient();
  const account = await admin.from("accounts").select("is_adult_confirmed").eq("id", user.id).maybeSingle();
  logDb("accounts select", account.error);
  return { accountId: user.id, adult: Boolean(account.data?.is_adult_confirmed) };
}

export async function establishShopSession(input: { tokens: TokenSet; sub: string; email: string }, cookieSink?: PendingAuthCookie[]) {
  const core = await loadCustomerCore(input.tokens.accessToken);
  const customer = core.customer;
  const customerGid = customer.id;
  const admin = createAdminClient();
  const existingRes = await admin.from("accounts").select("id, email, display_name, is_adult_confirmed").eq("shopify_customer_id", customerGid).maybeSingle();
  logDb("accounts select", existingRes.error);
  const existing = existingRes.data;
  let accountId = existing?.id as string | undefined;
  const email = (customer.emailAddress?.emailAddress || input.email).trim().toLowerCase();
  let adult = Boolean(existing?.is_adult_confirmed);
  let decision = nameToStore(customer, existing?.display_name, adult);

  if (!accountId && existingRes.error) {
    const byEmail = await admin.from("accounts").select("id, display_name, is_adult_confirmed").eq("email", email).maybeSingle();
    logDb("accounts select", byEmail.error);
    if (!byEmail.data?.id) throw new ShopifyAuthError("We couldn't open your club account.", existingRes.error.code || "account");
    accountId = byEmail.data.id;
    adult = Boolean(byEmail.data.is_adult_confirmed);
    decision = nameToStore(customer, byEmail.data.display_name, adult);
  } else if (!accountId) {
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: decision.name ? { display_name: decision.name } : {},
    });
    if (created.error || !created.data.user) {
      const byEmail = await admin.from("accounts").select("id, display_name, is_adult_confirmed").eq("email", email).maybeSingle();
      logDb("accounts select", byEmail.error);
      if (!byEmail.data?.id) throw new ShopifyAuthError("We couldn't open your club account.", "account");
      accountId = byEmail.data.id;
      adult = Boolean(byEmail.data.is_adult_confirmed);
      decision = nameToStore(customer, byEmail.data.display_name, adult);
    } else {
      accountId = created.data.user.id;
    }
  } else if (existing?.email && existing.email.toLowerCase() !== email) {
    const emailUpdate = await admin.auth.admin.updateUserById(accountId, { email, email_confirm: true });
    if (emailUpdate.error) logDb("auth email update", { message: emailUpdate.error.message });
  }
  if (!accountId) throw new ShopifyAuthError("We couldn't open your club account.", "account");

  const ensured = await ensureAccountRow(admin, accountId, email, decision.write ? decision.name : null, customerGid);
  if (ensured.accountId !== accountId) {
    accountId = ensured.accountId;
    const owner = await admin.from("accounts").select("email, display_name, is_adult_confirmed").eq("id", accountId).maybeSingle();
    logDb("accounts select", owner.error);
    if (owner.data) {
      adult = Boolean(owner.data.is_adult_confirmed);
      decision = nameToStore(customer, owner.data.display_name, adult);
    }
  }
  if (ensured.adult != null) adult = ensured.adult;

  const linkEmail = (ensured.email || email).trim().toLowerCase();
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: linkEmail });
  console.info(`[profile] refreshed source=${decision.source} changed=${decision.changed} coreOk=true fallbackOk=false`);

  const tokenHash = link.data.properties?.hashed_token;
  if (link.error || !tokenHash) {
    logDb("magic link", link.error ? { message: link.error.message } : { code: "session", message: "Missing magic link token." });
    throw new ShopifyAuthError("We couldn't open your club account.", "session");
  }
  const supabase = await createClient(cookieSink);
  const verified = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verified.error) throw new ShopifyAuthError("We couldn't open your club account.", "session");
  const authed = await supabase.auth.getUser();
  if (authed.data.user?.id && authed.data.user.id !== accountId) {
    console.warn("[profile] shop session stored for the signed-in account");
    accountId = authed.data.user.id;
    const fresh = await admin.from("accounts").select("is_adult_confirmed").eq("id", accountId).maybeSingle();
    logDb("accounts select", fresh.error);
    if (fresh.data) adult = Boolean(fresh.data.is_adult_confirmed);
    await ensureAccountRow(admin, accountId, linkEmail, decision.write ? decision.name : null, customerGid);
  }

  const saved = await saveTokens(accountId, customerGid, input.sub, input.tokens, true);
  return { accountId, adult, sessionWriteError: saved.ok ? null : saved.error ?? { code: "db", message: "Session write failed." } };
}

export async function refreshShopProfile(accountId: string, options: { maxAgeMs?: number; coreOnly?: boolean } = {}) {
  const timer = startTimer("profile");
  const maxAge = options.maxAgeMs ?? PROFILE_GAP_MS;
  const admin = createAdminClient();
  if (profileColumnMissing.current && recentlyTried(accountId)) {
    timer.mark("limited");
    timer.done();
    return { refreshed: false as const };
  }
  const sessionRes = await admin.from("shopify_customer_sessions").select("profile_synced_at").eq("account_id", accountId).maybeSingle();
  const missingColumn = logDb("profile select", sessionRes.error);
  if (!missingColumn) {
    const synced = sessionRes.data?.profile_synced_at ? Date.parse(sessionRes.data.profile_synced_at) : 0;
    if (synced && Date.now() - synced < maxAge) {
      timer.mark("fresh");
      timer.done();
      return { refreshed: false as const };
    }
  } else if (recentlyTried(accountId)) {
    timer.done();
    return { refreshed: false as const };
  }
  const { accessToken } = await accessTokenFor(accountId);
  timer.mark("token");
  const core = await loadCustomerCore(accessToken);
  let customer = core.customer;
  let fallbackOk = true;
  if (!options.coreOnly && !customer.firstName?.trim()) {
    const fallback = await loadCustomerNameFallbacks(accessToken);
    fallbackOk = fallback.ok;
    customer = applyNameFallbacks(customer, fallback.ok ? fallback.customer : null);
  }
  timer.mark("shopify");
  const accountRes = await admin.from("accounts").select("display_name, email, is_adult_confirmed").eq("id", accountId).maybeSingle();
  logDb("accounts select", accountRes.error);
  const account = accountRes.data;
  const decision = nameToStore(customer, account?.display_name, Boolean(account?.is_adult_confirmed));
  const email = customer.emailAddress?.emailAddress?.trim().toLowerCase() ?? "";
  if (decision.write && decision.name) {
    const named = await admin.from("accounts").update({ display_name: decision.name }).eq("id", accountId);
    logDb("accounts name", named.error);
  }
  if (customer.id) await relinkAccountCustomer(admin, accountId, customer.id);
  if (email && account?.email && account.email.toLowerCase() !== email) {
    const emailUpdate = await admin.auth.admin.updateUserById(accountId, { email, email_confirm: true });
    if (emailUpdate.error) logDb("auth email update", { message: emailUpdate.error.message });
    else {
      const emailed = await admin.from("accounts").update({ email }).eq("id", accountId);
      logDb("accounts email", emailed.error);
    }
  }
  const marked = await admin.from("shopify_customer_sessions").update({ profile_synced_at: new Date().toISOString() }).eq("account_id", accountId);
  logDb("profile stamp", marked.error);
  console.info(`[profile] refreshed source=${decision.source} changed=${decision.changed} coreOk=true fallbackOk=${fallbackOk}`);
  timer.mark("save");
  timer.done();
  return { refreshed: true as const, source: decision.source, changed: decision.changed };
}

export async function syncOwnedPacks(accountId: string, accessToken: string, force = false) {
  const timer = startTimer("packs");
  const admin = createAdminClient();
  const { data: row } = await admin.from("shopify_customer_sessions").select("synced_at").eq("account_id", accountId).maybeSingle();
  const syncedAt = row?.synced_at ? Date.parse(row.synced_at) : 0;
  const recent = Boolean(syncedAt && Date.now() - syncedAt < SYNC_GAP_MS);
  if (!force && recent && !(await clubOwnershipMissing(admin, accountId))) {
    timer.mark("fresh");
    timer.done();
    return { refreshed: false as const, orders: null, ownershipWriteError: null };
  }

  let token = accessToken;
  try {
    const fresh = await accessTokenFor(accountId);
    token = fresh.accessToken;
  } catch (error) {
    if (error instanceof ShopifyAuthError && error.code === "invalid_token") throw error;
  }

  let loaded;
  try {
    loaded = await loadCustomerOrders(token);
  } catch (error) {
    if (error instanceof ShopifyAuthError && error.code === "invalid_token") {
      const refreshed = await refreshStoredToken(accountId);
      loaded = await loadCustomerOrders(refreshed);
    } else if (error instanceof ShopifyAuthError && (error.code === "throttled" || error.code === "shop_unavailable")) {
      timer.done();
      return {
        refreshed: false as const,
        orders: { ok: false, errorCodes: [error.code], orders: [], customerId: null },
        ownershipWriteError: null,
      };
    } else {
      throw error;
    }
  }
  timer.mark("orders");
  const result = await writeOwnedPacks(accountId, loaded.orders);
  timer.mark("save");
  timer.done();
  if (!loaded.ok) console.warn("[packs] orders query failed", { codes: loaded.errorCodes.join(",") });
  if (result.ownershipWriteError) console.warn("[packs] ownership write failed", result.ownershipWriteError);
  return { ...result, orders: loaded };
}

async function refreshStoredToken(accountId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("shopify_customer_sessions").select("*").eq("account_id", accountId).maybeSingle();
  const row = data as StoredSession | null;
  const refreshToken = row ? openJson<string>(row.refresh_token, secret()) : null;
  if (!row || !refreshToken) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  try {
    const next = await refreshAccessToken(refreshToken);
    const saved = await saveTokens(accountId, row.customer_gid, row.shopify_sub, next);
    if (!saved.ok) throw new ShopifyAuthError("Shop session expired.", saved.error?.code || "db");
    return next.accessToken;
  } catch (error) {
    if (error instanceof ShopifyAuthError && (error.code === "invalid_grant" || error.code === "invalid_token" || error.code.startsWith("http_4"))) {
      await admin.from("shopify_customer_sessions").delete().eq("account_id", accountId);
      throw new ShopifyAuthError("Shop session expired.", "invalid_token");
    }
    throw error;
  }
}

async function clubOwnershipMissing(admin: ReturnType<typeof createAdminClient>, accountId: string) {
  const [shopRes, ownershipRes, packsRes] = await Promise.all([
    admin.from("shopify_owned_packs").select("handle, product_id").eq("account_id", accountId).eq("status", "owned"),
    admin.from("pack_ownership").select("pack_id").eq("account_id", accountId),
    admin.from("packs").select("id, slug, title, shopify_product_id"),
  ]);
  if (shopRes.error || ownershipRes.error || packsRes.error) return true;
  const ownedIds = new Set((ownershipRes.data ?? []).map((row) => row.pack_id));
  return (shopRes.data ?? []).some((row) => {
    const packId = catalogPackId(
      { handle: row.handle, productId: row.product_id ?? "", orderName: "", ownedSince: null },
      (packsRes.data ?? []) as CatalogPackRow[],
    );
    return Boolean(packId) && !ownedIds.has(packId);
  });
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
    admin.from("packs").select("id, slug, title, shopify_product_id"),
    admin.from("shopify_owned_packs").select("handle").eq("account_id", accountId),
  ]);
  const catalog = (packsRes.data ?? []) as CatalogPackRow[];
  const ownership = owned.flatMap((pack) => {
    const packId = catalogPackId(pack, catalog);
    if (!packId) return [];
    return [{
      account_id: accountId,
      pack_id: packId,
      source: "shopify_webhook" as const,
      shopify_order_id: pack.orderName,
    }];
  });
  const stale = (existingRes.data ?? []).map((row) => row.handle).filter((handle) => !keep.has(handle));
  const [savedPacks, removedPacks, savedOwnership] = await Promise.all([
    rows.length ? admin.from("shopify_owned_packs").upsert(rows, { onConflict: "account_id,handle" }) : Promise.resolve({ error: null }),
    stale.length ? admin.from("shopify_owned_packs").delete().eq("account_id", accountId).in("handle", stale) : Promise.resolve({ error: null }),
    ownership.length
      ? admin.from("pack_ownership").upsert(ownership, { onConflict: "account_id,pack_id", ignoreDuplicates: true })
      : Promise.resolve({ error: null }),
  ]);
  const ownershipWriteError = [savedPacks.error, removedPacks.error, savedOwnership.error, packsRes.error, existingRes.error]
    .filter((error) => error)
    .map((error) => publicDbError(error))[0] ?? null;
  if (!ownershipWriteError) {
    const marked = await admin.from("shopify_customer_sessions").update({ synced_at: now }).eq("account_id", accountId);
    if (marked.error) return { refreshed: true as const, count: owned.length, ownershipWriteError: publicDbError(marked.error) };
  }
  return { refreshed: true as const, count: owned.length, ownershipWriteError };
}

export async function accessTokenFor(accountId: string) {
  const admin = createAdminClient();
  const selected = await admin.from("shopify_customer_sessions").select("*").eq("account_id", accountId).maybeSingle();
  logDb("token select", selected.error);
  const row = selected.data as StoredSession | null;
  if (!row) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  const expires = Date.parse(row.access_expires_at);
  const refreshToken = openJson<string>(row.refresh_token, secret());
  const accessToken = openJson<string>(row.access_token, secret());
  if (!refreshToken || !accessToken) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  if (!tokenNeedsRefresh(expires, Date.now())) {
    return { accessToken, idToken: openJson<string>(row.id_token, secret()), refreshed: false };
  }
  try {
    const next = await refreshAccessToken(refreshToken);
    const saved = await saveTokens(accountId, row.customer_gid, row.shopify_sub, next);
    if (!saved.ok) throw new ShopifyAuthError("Shop session expired.", saved.error?.code || "db");
    return { accessToken: next.accessToken, idToken: next.idToken, refreshed: true };
  } catch (error) {
    if (error instanceof ShopifyAuthError && shopSignInRequired(error.code)) {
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

function shopSessionStore(admin: ReturnType<typeof createAdminClient>): SessionStore {
  return {
    async upsert(row, onConflict) {
      const saved = await admin.from("shopify_customer_sessions").upsert(row, { onConflict });
      return { error: saved.error ? { code: saved.error.code, message: saved.error.message } : null };
    },
    async deleteOtherCustomer(customerGid, accountId) {
      const deleted = await admin.from("shopify_customer_sessions").delete().eq("customer_gid", customerGid).neq("account_id", accountId);
      return { error: deleted.error ? { code: deleted.error.code, message: deleted.error.message } : null };
    },
    async selectByAccount(accountId) {
      const selected = await admin.from("shopify_customer_sessions").select("*").eq("account_id", accountId).maybeSingle();
      return {
        data: (selected.data as Record<string, unknown> | null) ?? null,
        error: selected.error ? { code: selected.error.code, message: selected.error.message } : null,
      };
    },
  };
}

export async function loadDebugSession(accountId: string, writeError: SessionWriteError | null) {
  return readDebugSession(shopSessionStore(createAdminClient()), accountId, writeError);
}

async function saveTokens(accountId: string, customerGid: string, sub: string, tokens: TokenSet, stampProfile = false) {
  const admin = createAdminClient();
  const seal = (value: string) => sealJson(value, secret());
  const saved = await persistShopSession(shopSessionStore(admin), {
    accountId,
    customerGid,
    sub,
    accessToken: seal(tokens.accessToken),
    accessExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000).toISOString(),
    refreshToken: seal(tokens.refreshToken),
    idToken: seal(tokens.idToken),
    shopId: shopifyCustomerEnv().shopId || null,
    profileSyncedAt: stampProfile ? new Date().toISOString() : null,
  });
  if (!saved.ok && saved.error) console.warn("[profile] save tokens failed", saved.error);
  else if (saved.omittedColumns.length) console.warn("[profile] session saved without columns", { columns: saved.omittedColumns.join(",") });
  return saved;
}

