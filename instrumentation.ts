export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const production = process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
  if (!production) return;
  const missing: string[] = [];
  if (!process.env.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!process.env.SUPABASE_ANON_KEY && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!process.env.APP_BASE_URL?.startsWith("https://")) missing.push("APP_BASE_URL (https required)");
  if (!process.env.SESSION_SECRET) missing.push("SESSION_SECRET");
  if (!process.env.SHOPIFY_SHOP_DOMAIN) missing.push("SHOPIFY_SHOP_DOMAIN");
  if (!process.env.SHOPIFY_SHOP_ID) missing.push("SHOPIFY_SHOP_ID");
  if (!process.env.SHOPIFY_CUSTOMER_CLIENT_ID && !process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID) missing.push("SHOPIFY_CUSTOMER_CLIENT_ID");
  if (!process.env.SHOPIFY_CUSTOMER_CLIENT_SECRET && !process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_SECRET) missing.push("SHOPIFY_CUSTOMER_CLIENT_SECRET");
  if (missing.length) {
    throw new Error(`Production is missing ${missing.join(", ")}.`);
  }
}
