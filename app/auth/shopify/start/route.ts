import { after } from "next/server";
import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { missingShopifyCustomerEnv, shopifyCallbackUrl, shopifyCookieSecure, shopifyCustomerEnv } from "@/lib/shopify/config";
import { shopifyDiscovery } from "@/lib/shopify/discovery";
import { codeChallenge, randomUrlSafe } from "@/lib/shopify/pkce";
import { sealJson } from "@/lib/shopify/seal";
import { existingShopSession, refreshShopProfile, syncOwnedPacks } from "@/lib/shopify/sync-account";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { startTimer } from "@/lib/timing";

export async function GET(request: Request) {
  const timer = startTimer("start");
  const missing = missingShopifyCustomerEnv();
  if (missing.length) {
    timer.done();
    return NextResponse.json(
      { error: `Shopify customer sign-in is not configured. Missing ${missing.join(", ")}.` },
      { status: 503 },
    );
  }
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const force = url.searchParams.get("force") === "1";
  if (!force) {
    const session = await existingShopSession();
    timer.mark("session");
    if (session) {
      const destination = session.adult ? returnTo : "/onboarding";
      after(() => {
        void refreshShopProfile(session.accountId).catch(logFailure);
        void syncOwnedPacks(session.accountId, "", false).catch(logFailure);
      });
      timer.done();
      return NextResponse.redirect(`${siteUrl()}${destination}`);
    }
  }
  const state = randomUrlSafe(32);
  const nonce = randomUrlSafe(32);
  const verifier = randomUrlSafe(32);
  const env = shopifyCustomerEnv();
  const discovery = await shopifyDiscovery();
  timer.mark("discovery");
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
  timer.mark("redirect");
  timer.done();
  return response;
}

function safeReturnTo(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return "/club";
  if (value === "/my-packs" || value.startsWith("/my-packs?")) return "/club";
  return value;
}

function logFailure(error: unknown) {
  if (error instanceof ShopifyAuthError) console.warn("[profile] refresh failed", { code: error.code });
  else console.warn("[profile] refresh failed", { message: error instanceof Error ? error.message : "error" });
}
