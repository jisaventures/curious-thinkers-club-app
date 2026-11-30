import "server-only";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyProductFromAdmin, type ShopifyProduct } from "@/lib/shopify/pack-link";

const PRODUCT_FIELDS = `
  id
  handle
  title
  productType
  status
  featuredImage { url }
`;

type AdminToken = { accessToken: string; expiresAt: number };
let cached: AdminToken | null = null;

export function adminApiConfigured() {
  return Boolean(process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || (process.env.SHOPIFY_ADMIN_CLIENT_ID && process.env.SHOPIFY_ADMIN_CLIENT_SECRET));
}

async function adminAccessToken() {
  const staticToken = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN?.trim();
  if (staticToken) return staticToken;
  const clientId = process.env.SHOPIFY_ADMIN_CLIENT_ID?.trim();
  const clientSecret = process.env.SHOPIFY_ADMIN_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("admin_api_unconfigured");
  if (cached && cached.expiresAt - Date.now() > 60_000) return cached.accessToken;
  const domain = shopifyCustomerEnv().domain;
  const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!response.ok || !body.access_token) throw new Error("admin_token");
  cached = { accessToken: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

async function adminGraphql<T>(query: string, variables?: Record<string, unknown>) {
  const domain = shopifyCustomerEnv().domain;
  const token = await adminAccessToken();
  const response = await fetch(`https://${domain}/admin/api/2026-10/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json().catch(() => null)) as { data?: T; errors?: Array<{ message?: string }> } | null;
  if (!response.ok || !body?.data) throw new Error(body?.errors?.[0]?.message ? "admin_graphql" : "admin_graphql");
  return body.data;
}

export async function fetchShopifyProduct(id: string): Promise<ShopifyProduct | null> {
  const data = await adminGraphql<{ product: Parameters<typeof shopifyProductFromAdmin>[0] | null }>(
    `query CtcProduct($id: ID!) { product(id: $id) { ${PRODUCT_FIELDS} } }`,
    { id },
  );
  return data.product ? shopifyProductFromAdmin(data.product) : null;
}

export async function fetchShopifyProducts(): Promise<ShopifyProduct[]> {
  const products: ShopifyProduct[] = [];
  let cursor: string | null = null;
  do {
    const data: { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Array<Parameters<typeof shopifyProductFromAdmin>[0]> } } = await adminGraphql(
      `query CtcProducts($cursor: String) { products(first: 50, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { ${PRODUCT_FIELDS} } } }`,
      { cursor },
    );
    for (const node of data.products.nodes) {
      const product = shopifyProductFromAdmin(node);
      if (product) products.push(product);
    }
    cursor = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (cursor);
  return products;
}
