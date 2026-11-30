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

export async function loadCustomerOrders(accessToken: string) {
  const orders: ShopOrder[] = [];
  let customer: CustomerPayload["customer"] = null;
  let after: string | null = null;
  do {
    const result: GraphqlResult<CustomerPayload> = await customerGraphql<CustomerPayload>(accessToken, CUSTOMER_QUERY, { after }, "CtcOwnedPacks");
    customer = result.data.customer ?? customer;
    const page = result.data.customer?.orders;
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
