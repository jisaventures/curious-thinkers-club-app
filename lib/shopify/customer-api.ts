import "server-only";
import { shopifyCallbackUrl, shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyDiscovery, shopifyUserAgent, type ShopifyDiscovery } from "@/lib/shopify/discovery";
import type { ShopOrder } from "@/lib/shopify/ownership";

export type TokenSet = {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  idToken: string;
};

const BASICS_QUERY = `
query CtcCustomerBasics {
  customer {
    id
    firstName
    lastName
    displayName
    emailAddress { emailAddress }
    defaultAddress { firstName lastName }
    addresses(first: 5) { nodes { firstName lastName } }
    orders(first: 5, sortKey: PROCESSED_AT, reverse: true) {
      nodes { billingAddress { firstName lastName } shippingAddress { firstName lastName } }
    }
  }
}`;

const CUSTOMER_QUERY = `
query CtcOwnedPacks($after: String) {
  customer {
    id
    firstName
    lastName
    displayName
    emailAddress { emailAddress }
    orders(first: 50, after: $after, sortKey: PROCESSED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        name
        processedAt
        cancelledAt
        financialStatus
        lineItems(first: 100) {
          nodes {
            id
            name
            productId
            variantId
            productType
            sku
            quantity
            refundableQuantity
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

export class ShopifyAuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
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

type CustomerPayload = {
  customer?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    displayName?: string | null;
    emailAddress?: { emailAddress?: string | null } | null;
    orders?: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Array<{
        name: string;
        processedAt: string | null;
        cancelledAt: string | null;
        financialStatus: string | null;
        lineItems: { nodes: Array<{ productId: string | null; productType: string | null; refundableQuantity: number }> };
      }>;
    };
  } | null;
};

export type ShopCustomer = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  emailAddress?: { emailAddress?: string | null } | null;
  defaultAddress?: { firstName?: string | null; lastName?: string | null } | null;
  addresses?: { nodes?: Array<{ firstName?: string | null; lastName?: string | null } | null> | null } | null;
  orders?: {
    nodes?: Array<{
      billingAddress?: { firstName?: string | null; lastName?: string | null } | null;
      shippingAddress?: { firstName?: string | null; lastName?: string | null } | null;
    } | null> | null;
  } | null;
};

export async function loadCustomerBasics(accessToken: string) {
  const data = await customerGraphql<{ customer?: ShopCustomer | null }>(accessToken, BASICS_QUERY);
  if (!data.customer?.id) throw new ShopifyAuthError("We couldn't read your shop account.", "customer");
  return data.customer;
}

async function customerGraphql<T>(accessToken: string, query: string, variables?: Record<string, unknown>) {
  const discovery = await shopifyDiscovery();
  let retriedRateLimit = false;
  for (;;) {
    const response = await fetch(discovery.graphqlApi, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: accessToken,
        "User-Agent": shopifyUserAgent(),
      },
      body: JSON.stringify({ query, variables }),
    });
    if (response.status === 401) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
    if (response.status === 429) {
      if (!retriedRateLimit) {
        retriedRateLimit = true;
        const retryAfter = Number(response.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) : 1;
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
      throw new ShopifyAuthError("The shop is busy. Your saved packs are still here.", "throttled");
    }
    retriedRateLimit = false;
    if (response.status === 402 || response.status === 423) throw new ShopifyAuthError("The shop is unavailable just now.", "shop_unavailable");
    if (!response.ok) throw new ShopifyAuthError("We couldn't read your shop account.", `http_${response.status}`);
    const payload = (await response.json()) as { data?: T; errors?: Array<{ extensions?: { code?: string } }> };
    if (payload.errors?.length) {
      const throttled = payload.errors.some((error) => error.extensions?.code === "THROTTLED");
      console.warn(`Shopify customer query failed (${payload.errors.length} errors).`);
      throw new ShopifyAuthError(throttled ? "The shop is busy. Your saved packs are still here." : "We couldn't read your shop account.", throttled ? "throttled" : "graphql");
    }
    return payload.data ?? ({} as T);
  }
}

export async function loadCustomerOrders(accessToken: string) {
  const discovery = await shopifyDiscovery();
  const orders: ShopOrder[] = [];
  let customer: CustomerPayload["customer"] = null;
  let after: string | null = null;
  let retriedRateLimit = false;
  do {
    const response = await fetch(discovery.graphqlApi, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: accessToken,
        "User-Agent": shopifyUserAgent(),
      },
      body: JSON.stringify({ query: CUSTOMER_QUERY, variables: { after } }),
    });
    if (response.status === 401) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
    if (response.status === 429) {
      if (!retriedRateLimit) {
        retriedRateLimit = true;
        const retryAfter = Number(response.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) : 1;
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
      throw new ShopifyAuthError("The shop is busy. Your saved packs are still here.", "throttled");
    }
    retriedRateLimit = false;
    if (response.status === 402 || response.status === 423) throw new ShopifyAuthError("The shop is unavailable just now.", "shop_unavailable");
    if (!response.ok) throw new ShopifyAuthError("We couldn't read your packs.", `http_${response.status}`);
    const payload = (await response.json()) as { data?: CustomerPayload; errors?: Array<{ message?: string; extensions?: { code?: string } }> };
    if (payload.errors?.length) {
      const throttled = payload.errors.some((error) => error.extensions?.code === "THROTTLED");
      console.warn(`Shopify customer query CtcOwnedPacks failed (${payload.errors.length} errors).`);
      throw new ShopifyAuthError(throttled ? "The shop is busy. Your saved packs are still here." : "We couldn't read your packs.", throttled ? "throttled" : "graphql");
    }
    customer = payload.data?.customer ?? customer;
    const page = payload.data?.customer?.orders;
    for (const node of page?.nodes ?? []) {
      orders.push({
        name: node.name,
        processedAt: node.processedAt,
        cancelledAt: node.cancelledAt,
        financialStatus: node.financialStatus,
        lineItems: node.lineItems.nodes.map((line) => ({
          productId: line.productId,
          productType: line.productType,
          refundableQuantity: line.refundableQuantity ?? 0,
        })),
      });
    }
    after = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  if (!customer?.id) throw new ShopifyAuthError("We couldn't read your shop account.", "customer");
  return { customer, orders };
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
