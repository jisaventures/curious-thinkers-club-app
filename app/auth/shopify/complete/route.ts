import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { shopifyCookieSecure, shopifyCustomerEnv } from "@/lib/shopify/config";
import { exchangeAuthorizationCode, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { shopifyDiscovery } from "@/lib/shopify/discovery";
import { verifyIdToken } from "@/lib/shopify/jwt";
import { safeEqual } from "@/lib/shopify/pkce";
import { openJson } from "@/lib/shopify/seal";
import { SHOP_SESSION_ERROR_COOKIE } from "@/lib/shopify/session-store";
import { establishShopSession, refreshShopProfile, syncOwnedPacks } from "@/lib/shopify/sync-account";
import { type PendingAuthCookie } from "@/lib/supabase/server";
import { startTimer } from "@/lib/timing";

type Pkce = { state: string; nonce: string; verifier: string; returnTo: string; exp: number };

export async function GET(request: Request) {
  const timer = startTimer("complete");
  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  if (error) {
    console.warn(`Shopify sign-in was not completed (${error}).`);
    timer.done();
    return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=denied`);
  }
  const jar = await cookies();
  const sealed = jar.get("ctc_shopify_pkce")?.value ?? "";
  const stored = sealed ? openJson<Pkce>(sealed, shopifyCustomerEnv().sessionSecret) : null;
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!stored || stored.exp < Date.now() || !safeEqual(stored.state, state) || !code) {
    timer.done();
    return new NextResponse(
      `<!doctype html><title>Sign-in didn't complete</title><body style="font-family:sans-serif;padding:2rem"><h1>Sign-in didn't complete</h1><p>That sign-in link has expired. Please start again.</p><p><a href="/auth/shopify/login">Try again</a></p></body>`,
      { status: 400, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  try {
    const tokens = await exchangeAuthorizationCode(code, stored.verifier);
    timer.mark("token");
    const discovery = await shopifyDiscovery();
    timer.mark("discovery");
    const claims = await verifyIdToken(tokens.idToken, discovery.jwksUri, {
      issuer: discovery.issuer,
      clientId: shopifyCustomerEnv().clientId,
      nonce: stored.nonce,
    });
    timer.mark("jwks");
    if (!claims.email || claims.email_verified === false) {
      timer.done();
      return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=email`);
    }
    const authCookies: PendingAuthCookie[] = [];
    const session = await establishShopSession({
      tokens,
      sub: claims.sub ?? "",
      email: claims.email,
    }, authCookies);
    timer.mark("session");
    if (!session.sessionWriteError) {
      await refreshShopProfile(session.accountId, { maxAgeMs: 0, coreOnly: true }).catch((caught) => {
        const codeName = caught instanceof ShopifyAuthError ? caught.code : caught instanceof Error ? caught.message : "error";
        console.warn("[profile] refresh failed", { code: codeName });
      });
      after(() => {
        void syncOwnedPacks(session.accountId, "", true).catch((caught) => {
          const codeName = caught instanceof ShopifyAuthError ? caught.code : caught instanceof Error ? caught.message : "error";
          console.warn("[profile] pack sync failed", { code: codeName });
        });
      });
    }
    timer.mark("name");
    const next = session.adult ? (stored.returnTo === "/my-packs" ? "/club" : stored.returnTo || "/club") : "/onboarding";
    const response = NextResponse.redirect(`${siteUrl()}${next.startsWith("/") ? next : "/club"}`);
    response.cookies.set("ctc_shopify_pkce", "", { path: "/", maxAge: 0 });
    for (const cookie of authCookies) response.cookies.set(cookie.name, cookie.value, cookie.options);
    if (session.sessionWriteError) {
      console.warn("[profile] sign-in session write failed", session.sessionWriteError);
      response.cookies.set(SHOP_SESSION_ERROR_COOKIE, JSON.stringify(session.sessionWriteError), {
        httpOnly: true,
        secure: shopifyCookieSecure(),
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 30,
      });
    } else {
      response.cookies.set(SHOP_SESSION_ERROR_COOKIE, "", { path: "/", maxAge: 0 });
    }
    timer.done();
    return response;
  } catch (caught) {
    timer.done();
    const codeName = caught instanceof ShopifyAuthError ? caught.code : "token";
    if (codeName !== "invalid_client") console.warn("[profile] sign-in failed", { code: codeName, message: caught instanceof Error ? caught.message : "error" });
    const reason = codeName === "invalid_grant" ? "expired" : codeName === "invalid_client" ? "config" : "token";
    return NextResponse.redirect(`${siteUrl()}/auth/shopify/error?reason=${reason}`);
  }
}
