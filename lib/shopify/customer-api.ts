import "server-only";
import { shopifyCallbackUrl, shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyDiscovery, shopifyGraphqlApi, shopifyUserAgent, type ShopifyDiscovery } from "@/lib/shopify/discovery";
import { applyNameFallbacks, customerGraphql as postCustomerGraphql, interpretCustomerHttp, ShopifyAuthError, type GraphqlResult, type SafeGraphqlError, type ShopCustomer } from "@/lib/shopify/graphql-result";
import type { ShopOrder } from "@/lib/shopify/ownership";

export { applyNameFallbacks, interpretCustomerHttp, ShopifyAuthError, type GraphqlResult, type SafeGraphqlError, type ShopCustomer };

export type TokenSet = {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  idToken: string;
};

const CORE_QUERY = `
query CtcCustomerCore {
  customer {
    id
    firstName
    lastName
    displayName
    emailAddress { emailAddress }
  }
}`;

const FALLBACK_QUERY = `
query CtcCustomerNameFallbacks {
  customer {
    defaultAddress { firstName }
    addresses(first: 5) { nodes { firstName } }
    orders(first: 5, sortKey: PROCESSED_AT, reverse: true) {
      nodes {
        billingAddress { firstName }
        shippingAddress { firstName }
      }
    }
  }
}`;

const ORDERS_RICH_QUERY = `
query CtcOwnedPacks($after: String) {
  customer {
    id
    orders(first: 50, after: $after, sortKey: PROCESSED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        processedAt
        cancelledAt
        financialStatus
        totalPrice { amount }
        lineItems(first: 100) {
          nodes {
            title
            productId
            productType
            refundableQuantity
          }
        }
      }
    }
  }
}`;

const ORDERS_SLIM_QUERY = `
query CtcOwnedPacksSlim($after: String) {
  customer {
    id
    orders(first: 50, after: $after, sortKey: PROCESSED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        processedAt
        cancelledAt
        financialStatus
        lineItems(first: 100) {
          nodes {
            title
            productId
            quantity
          }
        }
      }
    }
  }
}`;

function basicAuth() {
  const { clientId, clientSecret } = shopifyCustomerEnv();
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

function tokenHeaders(discovery: ShopifyDiscovery) {
  void discovery;
  return {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: basicAuth(),
    "User-Agent": shopifyUserAgent(),
    Origin: shopifyCustomerEnv().appBaseUrl,
    Accept: "application/json",
  };
}

async function readTokenError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  const code = body.error || `http_${response.status}`;
  if (code === "invalid_client") console.error("Shopify customer token rejected the client id or secret.");
  else console.warn(`Shopify customer token error: ${code}`);
  return new ShopifyAuthError("Sign-in didn't complete. Please try again.", code);
}

export async function exchangeAuthorizationCode(code: string, verifier: string): Promise<TokenSet> {
  const discovery = await shopifyDiscovery();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: shopifyCustomerEnv().clientId,
    redirect_uri: shopifyCallbackUrl(),
    code,
    code_verifier: verifier,
  });
  const response = await fetch(discovery.tokenEndpoint, { method: "POST", headers: tokenHeaders(discovery), body });
  if (!response.ok) throw await readTokenError(response);
  return readTokenSet(await response.json());
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenSet> {
  const discovery = await shopifyDiscovery();
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: shopifyCustomerEnv().clientId,
    refresh_token: refreshToken,
  });
  const response = await fetch(discovery.tokenEndpoint, { method: "POST", headers: tokenHeaders(discovery), body });
  if (!response.ok) throw await readTokenError(response);
  return readTokenSet(await response.json());
}

function readTokenSet(payload: { access_token?: string; expires_in?: number; refresh_token?: string; id_token?: string }): TokenSet {
  if (!payload.access_token || !payload.refresh_token || !payload.id_token) {
    throw new ShopifyAuthError("Sign-in didn't complete. Please try again.", "missing_token");
  }
  return {
    accessToken: payload.access_token,
    expiresIn: payload.expires_in ?? 3600,
    refreshToken: payload.refresh_token,
    idToken: payload.id_token,
  };
}

type OrderNode = {
  name?: string | null;
  processedAt?: string | null;
  cancelledAt?: string | null;
  financialStatus?: string | null;
  totalPrice?: { amount?: string | null } | null;
  lineItems?: {
    nodes?: Array<{
      title?: string | null;
      productId?: string | null;
      productType?: string | null;
      refundableQuantity?: number | null;
    } | null> | null;
  } | null;
};

type CustomerPayload = {
  customer?: {
    id: string;
    orders?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      nodes?: Array<OrderNode | null>;
    } | null;
  } | null;
};

function ordersFromPayload(payload: CustomerPayload | null): ShopOrder[] {
  const orders: ShopOrder[] = [];
  for (const node of payload?.customer?.orders?.nodes ?? []) {
    if (!node) continue;
    orders.push({
      name: node.name ?? "",
      processedAt: node.processedAt ?? null,
      cancelledAt: node.cancelledAt ?? null,
      financialStatus: node.financialStatus ?? null,
      totalAmount: node.totalPrice?.amount ?? null,
      lineItems: (node.lineItems?.nodes ?? []).flatMap((line) => {
        if (!line) return [];
        return [{
          title: line.title ?? null,
          productId: line.productId ?? null,
          productType: line.productType ?? null,
          refundableQuantity: typeof line.refundableQuantity === "number" ? line.refundableQuantity : null,
        }];
      }),
    });
  }
  return orders;
}

export async function loadCustomerCore(accessToken: string) {
  const result = await customerGraphql<{ customer?: ShopCustomer | null }>(accessToken, CORE_QUERY, undefined, "CtcCustomerCore");
  if (!result.data.customer?.id) throw new ShopifyAuthError("We couldn't read your shop account.", "customer");
  return { ...result, customer: result.data.customer };
}

export async function loadCustomerNameFallbacks(accessToken: string) {
  try {
    const result = await customerGraphql<{ customer?: ShopCustomer | null }>(accessToken, FALLBACK_QUERY, undefined, "CtcCustomerNameFallbacks");
    return { ok: true as const, customer: result.data.customer ?? null, errors: result.errors, httpStatus: result.httpStatus };
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : "graphql";
    return { ok: false as const, customer: null, errors: [{ code, path: "customer" }], httpStatus: code === "invalid_token" ? 401 : 0 };
  }
}

export async function loadCustomerBasics(accessToken: string) {
  const core = await loadCustomerCore(accessToken);
  if (core.customer.firstName?.trim()) return core.customer;
  const fallback = await loadCustomerNameFallbacks(accessToken);
  return applyNameFallbacks(core.customer, fallback.ok ? fallback.customer : null);
}

export async function customerGraphql<T>(accessToken: string, query: string, variables?: Record<string, unknown>, queryName = "customer") {
  const endpoint = await shopifyGraphqlApi();
  return postCustomerGraphql<T>(endpoint.url, accessToken, query, variables, queryName);
}

export type OrdersRead = {
  orders: ShopOrder[];
  customerId: string | null;
  ok: boolean;
  errorCodes: string[];
};

async function readOrderPages(accessToken: string, query: string, queryName: string): Promise<OrdersRead> {
  const orders: ShopOrder[] = [];
  const errorCodes = new Set<string>();
  let customerId: string | null = null;
  let after: string | null = null;
  try {
    do {
      const result: GraphqlResult<CustomerPayload> = await customerGraphql<CustomerPayload>(accessToken, query, { after }, queryName);
      for (const error of result.errors) errorCodes.add(error.code);
      const page = result.data.customer?.orders ?? null;
      customerId = result.data.customer?.id ?? customerId;
      orders.push(...ordersFromPayload({ customer: { id: customerId ?? "", orders: page ?? null } }));
      after = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor ?? null : null;
    } while (after);
    return { orders, customerId, ok: true, errorCodes: [...errorCodes] };
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : "graphql";
    if (code === "invalid_token" || code === "throttled" || code === "shop_unavailable" || code.startsWith("http_5")) throw error;
    errorCodes.add(code);
    return { orders, customerId, ok: false, errorCodes: [...errorCodes] };
  }
}

export async function loadCustomerOrders(accessToken: string): Promise<OrdersRead> {
  const rich = await readOrderPages(accessToken, ORDERS_RICH_QUERY, "CtcOwnedPacks");
  if (rich.ok && (rich.orders.length > 0 || rich.errorCodes.length === 0)) return rich;
  const slim = await readOrderPages(accessToken, ORDERS_SLIM_QUERY, "CtcOwnedPacksSlim");
  return {
    orders: slim.orders.length ? slim.orders : rich.orders,
    customerId: slim.customerId ?? rich.customerId,
    ok: slim.ok || rich.orders.length > 0,
    errorCodes: [...new Set([...rich.errorCodes, ...slim.errorCodes])],
  };
}

export async function revokeRefreshToken(refreshToken: string) {
  const discovery = await shopifyDiscovery();
  await fetch(discovery.revocationEndpoint, {
    method: "POST",
    headers: tokenHeaders(discovery),
    body: new URLSearchParams({
      token: refreshToken,
      client_id: shopifyCustomerEnv().clientId,
    }),
  }).catch(() => undefined);
}
