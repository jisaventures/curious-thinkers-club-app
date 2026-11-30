import { NextResponse } from "next/server";
import { missingShopifyCustomerEnv, shopifyCallbackUrl, shopifyCookieSecure, shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyDiscovery } from "@/lib/shopify/discovery";
import { codeChallenge, randomUrlSafe } from "@/lib/shopify/pkce";
import { sealJson } from "@/lib/shopify/seal";

export async function GET(request: Request) {
  const missing = missingShopifyCustomerEnv();
  if (missing.length) {
    return NextResponse.json(
      { error: `Shopify customer sign-in is not configured. Missing ${missing.join(", ")}.` },
      { status: 503 },
    );
  }
  const env = shopifyCustomerEnv();
  const url = new URL(request.url);
  if (new URL(request.url).host !== new URL(env.appBaseUrl).host) {
    return NextResponse.redirect(new URL(url.pathname + url.search, env.appBaseUrl), 307);
  }
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const state = randomUrlSafe(32);
  const nonce = randomUrlSafe(32);
  const verifier = randomUrlSafe(32);
  const discovery = await shopifyDiscovery();
  const authorize = new URL(discovery.authorizationEndpoint);
  authorize.searchParams.set("client_id", env.clientId);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("redirect_uri", shopifyCallbackUrl());
  authorize.searchParams.set("scope", "openid email customer-account-api:full");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("nonce", nonce);
  authorize.searchParams.set("code_challenge", codeChallenge(verifier));
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("locale", "en-GB");
  const response = NextResponse.redirect(authorize);
  response.cookies.set("ctc_shopify_pkce", sealJson({ state, nonce, verifier, returnTo, exp: Date.now() + 10 * 60 * 1000 }, env.sessionSecret), {
    httpOnly: true,
    secure: shopifyCookieSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 10,
  });
  return response;
}

function safeReturnTo(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return "/my-packs";
  return value;
}
