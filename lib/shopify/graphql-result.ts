export class ShopifyAuthError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

export type SafeGraphqlError = { code: string; path: string };

export type GraphqlResult<T> = {
  data: T;
  errors: SafeGraphqlError[];
  httpStatus: number;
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

type RawGraphqlError = { extensions?: { code?: string }; path?: Array<string | number> };

export function safeGraphqlErrors(errors: RawGraphqlError[] | undefined): SafeGraphqlError[] {
  return (errors ?? []).map((error) => ({
    code: error.extensions?.code || "UNKNOWN",
    path: (error.path ?? []).map(String).join("."),
  }));
}

export function interpretCustomerHttp<T>(status: number, body: unknown, queryName: string): GraphqlResult<T> {
  if (status === 401) throw new ShopifyAuthError("Shop session expired.", "invalid_token");
  if (status === 429) throw new ShopifyAuthError("The shop is busy. Your saved packs are still here.", "throttled");
  if (status === 402 || status === 423) throw new ShopifyAuthError("The shop is unavailable just now.", "shop_unavailable");
  if (status >= 500) throw new ShopifyAuthError("We couldn't read your shop account.", `http_${status}`);
  const payload = (body ?? {}) as { data?: T | null; errors?: RawGraphqlError[] };
  const errors = safeGraphqlErrors(payload.errors);
  if (payload.data == null) {
    throw new ShopifyAuthError("We couldn't read your shop account.", errors[0]?.code || "graphql");
  }
  if (errors.length) {
    console.info("[shopify] customer query partial", {
      query: queryName,
      codes: errors.map((error) => error.code),
      paths: errors.map((error) => error.path),
    });
  }
  return { data: payload.data, errors, httpStatus: status };
}

export function applyNameFallbacks(core: ShopCustomer, extra: ShopCustomer | null): ShopCustomer {
  if (!extra) return core;
  return {
    ...core,
    defaultAddress: extra.defaultAddress ?? core.defaultAddress,
    addresses: extra.addresses ?? core.addresses,
    orders: extra.orders ?? core.orders,
  };
}

export async function customerGraphql<T>(endpoint: string, accessToken: string, query: string, variables: Record<string, unknown> | undefined, queryName: string) {
  let retriedRateLimit = false;
  for (;;) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: accessToken,
        "User-Agent": "CuriousThinkersClub/1.0",
        Accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
    if (response.status === 429 && !retriedRateLimit) {
      retriedRateLimit = true;
      continue;
    }
    const body = await response.json().catch(() => null);
    return interpretCustomerHttp<T>(response.status, body, queryName);
  }
}
