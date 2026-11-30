import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { exchangeAuthorizationCode, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { shopifyDiscovery } from "@/lib/shopify/discovery";
import { verifyIdToken } from "@/lib/shopify/jwt";
import { safeEqual } from "@/lib/shopify/pkce";
import { openJson } from "@/lib/shopify/seal";
import { establishShopSession } from "@/lib/shopify/sync-account";

type Pkce = { state: string; nonce: string; verifier: string; returnTo: string; exp: number };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  if (error) {
    console.warn(`Shopify sign-in was not completed (${error}).`);
    return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=denied`);
  }
  const jar = await cookies();
  const sealed = jar.get("ctc_shopify_pkce")?.value ?? "";
  const stored = sealed ? openJson<Pkce>(sealed, shopifyCustomerEnv().sessionSecret) : null;
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const reason = !sealed
    ? "no_cookie"
    : !stored
      ? "unreadable"
      : stored.exp < Date.now()
        ? "expired"
        : !safeEqual(stored.state, state)
          ? "state_mismatch"
          : !code
            ? "no_code"
            : "";
  if (reason || !stored) {
    console.warn(`Shopify callback state check failed (${reason || "unreadable"}) host=${url.host}`);
    return new NextResponse(
      `<!doctype html><title>Sign-in didn't complete</title><body style="font-family:sans-serif;padding:2rem"><h1>Sign-in didn't complete</h1><p>That sign-in link has expired. Please start again.</p><p><a href="${siteUrl()}/auth/shopify/login">Try again</a></p></body>`,
      { status: 400, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  try {
    const tokens = await exchangeAuthorizationCode(code, stored.verifier);
    const discovery = await shopifyDiscovery();
    const claims = await verifyIdToken(tokens.idToken, discovery.jwksUri, {
      issuer: discovery.issuer,
      clientId: shopifyCustomerEnv().clientId,
      nonce: stored.nonce,
    });
    if (!claims.email || claims.email_verified === false) {
      return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=email`);
    }
    const session = await establishShopSession({
      tokens,
      sub: claims.sub ?? "",
      email: claims.email,
    });
    const next = session.adult ? stored.returnTo || "/my-packs" : "/onboarding";
    const response = NextResponse.redirect(`${siteUrl()}${next.startsWith("/") ? next : "/my-packs"}`);
    response.cookies.set("ctc_shopify_pkce", "", { path: "/", maxAge: 0 });
    return response;
  } catch (caught) {
    const codeName = caught instanceof ShopifyAuthError ? caught.code : "token";
    if (codeName !== "invalid_client") console.warn(`Shopify callback failed (${codeName}).`);
    const reason = codeName === "invalid_grant" ? "expired" : codeName === "invalid_client" ? "config" : "token";
    return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=${reason}`);
  }
}
