import "server-only";

export type ShopifyCustomerEnv = {
  domain: string;
  shopId: string;
  clientId: string;
  clientSecret: string;
  appBaseUrl: string;
  sessionSecret: string;
};

export function shopifyCustomerEnv(): ShopifyCustomerEnv {
  return {
    domain: process.env.SHOPIFY_SHOP_DOMAIN || "",
    shopId: process.env.SHOPIFY_SHOP_ID || "",
    clientId: process.env.SHOPIFY_CUSTOMER_CLIENT_ID || process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID || "",
    clientSecret: process.env.SHOPIFY_CUSTOMER_CLIENT_SECRET || process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_SECRET || "",
    appBaseUrl: (process.env.APP_BASE_URL || process.env.SITE_URL || "").replace(/\/$/, ""),
    sessionSecret: process.env.SESSION_SECRET || "",
  };
}

export function missingShopifyCustomerEnv() {
  const env = shopifyCustomerEnv();
  const missing: string[] = [];
  if (!env.domain) missing.push("SHOPIFY_SHOP_DOMAIN");
  if (!env.shopId) missing.push("SHOPIFY_SHOP_ID");
  if (!env.clientId) missing.push("SHOPIFY_CUSTOMER_CLIENT_ID");
  if (!env.clientSecret) missing.push("SHOPIFY_CUSTOMER_CLIENT_SECRET");
  if (!env.appBaseUrl) missing.push("APP_BASE_URL");
  if (!env.appBaseUrl.startsWith("https://")) missing.push("APP_BASE_URL (https required)");
  if (!env.sessionSecret) missing.push("SESSION_SECRET");
  return missing;
}

export function shopifyCallbackUrl() {
  return `${shopifyCustomerEnv().appBaseUrl}/auth/shopify/callback`;
}

export function shopifyCookieSecure() {
  return shopifyCustomerEnv().appBaseUrl.startsWith("https://") || process.env.NODE_ENV === "production";
}
