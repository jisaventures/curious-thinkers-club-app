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

function fallback(): ShopifyDiscovery {
  const { shopId } = shopifyCustomerEnv();
  return {
    authorizationEndpoint: `https://shopify.com/authentication/${shopId}/oauth/authorize`,
    tokenEndpoint: `https://shopify.com/authentication/${shopId}/oauth/token`,
    endSessionEndpoint: `https://shopify.com/authentication/${shopId}/logout`,
    revocationEndpoint: `https://shopify.com/authentication/${shopId}/oauth/revoke`,
    jwksUri: `https://shopify.com/authentication/${shopId}/.well-known/jwks.json`,
    issuer: `https://shopify.com/authentication/${shopId}`,
    graphqlApi: `https://shopify.com/${shopId}/account/customer/api/2025-10/graphql`,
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
    if (!cached || Date.now() - cached.at > 60 * 60 * 1000) {
      void refreshDiscovery().catch(() => {});
    }
    return fallback();
  }
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.value;
  return refreshDiscovery();
}

export function shopifyUserAgent() {
  return USER_AGENT;
}
