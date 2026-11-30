import "server-only";
import { shopifyCustomerEnv } from "@/lib/shopify/config";

export type ShopifyDiscovery = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  endSessionEndpoint: string;
  revocationEndpoint: string;
  jwksUri: string;
  issuer: string;
  graphqlApi: string;
};

const USER_AGENT = "CuriousThinkersClub/1.0";
let cached: { at: number; value: ShopifyDiscovery } | null = null;
let graphqlCache: { at: number; url: string; source: "discovery" | "fallback" } | null = null;
let announced = false;

function versionFrom(url: string) {
  return url.match(/\/customer\/api\/([^/]+)\/graphql/)?.[1] || customerApiVersion();
}

function announce(url: string, source: "discovery" | "fallback") {
  if (announced) return;
  announced = true;
  console.info(`[shopify] customer api version=${versionFrom(url)} source=${source}`);
}

export function customerApiVersion() {
  return process.env.SHOPIFY_CUSTOMER_API_VERSION || "2026-10";
}

function fallback(): ShopifyDiscovery {
  const { shopId } = shopifyCustomerEnv();
  return {
    authorizationEndpoint: `https://shopify.com/authentication/${shopId}/oauth/authorize`,
    tokenEndpoint: `https://shopify.com/authentication/${shopId}/oauth/token`,
    endSessionEndpoint: `https://shopify.com/authentication/${shopId}/logout`,
    revocationEndpoint: `https://shopify.com/authentication/${shopId}/oauth/revoke`,
    jwksUri: `https://shopify.com/authentication/${shopId}/.well-known/jwks.json`,
    issuer: `https://shopify.com/authentication/${shopId}`,
    graphqlApi: `https://shopify.com/${shopId}/account/customer/api/${customerApiVersion()}/graphql`,
  };
}

async function refreshDiscovery() {
  const { domain } = shopifyCustomerEnv();
  try {
    const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
    const [oidcRes, apiRes] = await Promise.all([
      fetch(`https://${domain}/.well-known/openid-configuration`, { headers }),
      fetch(`https://${domain}/.well-known/customer-account-api`, { headers }),
    ]);
    if (!oidcRes.ok || !apiRes.ok) throw new Error(`discovery ${oidcRes.status}/${apiRes.status}`);
    const oidc = (await oidcRes.json()) as Record<string, string>;
    const api = (await apiRes.json()) as { graphql_api?: string };
    if (!oidc.authorization_endpoint || !oidc.token_endpoint || !api.graphql_api) {
      throw new Error("discovery missing endpoints");
    }
    const value: ShopifyDiscovery = {
      authorizationEndpoint: oidc.authorization_endpoint,
      tokenEndpoint: oidc.token_endpoint,
      endSessionEndpoint: oidc.end_session_endpoint,
      revocationEndpoint: oidc.revocation_endpoint,
      jwksUri: oidc.jwks_uri,
      issuer: oidc.issuer,
      graphqlApi: api.graphql_api,
    };
    cached = { at: Date.now(), value };
    return value;
  } catch (error) {
    console.warn("Shopify discovery failed, using fallback endpoints.", error instanceof Error ? error.message : "unknown");
    return fallback();
  }
}

export async function shopifyDiscovery(): Promise<ShopifyDiscovery> {
  if (shopifyCustomerEnv().shopId) {
    if (!cached || Date.now() - cached.at > 24 * 60 * 60 * 1000) {
      void refreshDiscovery().catch(() => {});
    }
    return fallback();
  }
  if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) return cached.value;
  return refreshDiscovery();
}

export async function shopifyGraphqlApi() {
  if (graphqlCache && Date.now() - graphqlCache.at < 24 * 60 * 60 * 1000) {
    return { url: graphqlCache.url, source: graphqlCache.source, version: versionFrom(graphqlCache.url) };
  }
  const { domain, shopId } = shopifyCustomerEnv();
  try {
    const response = await fetch(`https://${domain}/.well-known/customer-account-api`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      next: { revalidate: 86400 },
    });
    if (!response.ok) throw new Error(`discovery ${response.status}`);
    const api = (await response.json()) as { graphql_api?: string };
    if (!api.graphql_api || (shopId && !api.graphql_api.includes(`/${shopId}/`))) throw new Error("discovery endpoint");
    graphqlCache = { at: Date.now(), url: api.graphql_api, source: "discovery" };
  } catch {
    graphqlCache = { at: Date.now(), url: fallback().graphqlApi, source: "fallback" };
  }
  announce(graphqlCache.url, graphqlCache.source);
  return { url: graphqlCache.url, source: graphqlCache.source, version: versionFrom(graphqlCache.url) };
}

export function shopifyUserAgent() {
  return USER_AGENT;
}
