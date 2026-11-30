export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  if (process.env.AUTH_PROVIDER !== "shopify") return;
  const { missingShopifyCustomerEnv } = await import("@/lib/shopify/config");
  const missing = missingShopifyCustomerEnv();
  if (missing.length) {
    throw new Error(`Shopify customer sign-in is not configured. Missing ${missing.join(", ")}.`);
  }
}
