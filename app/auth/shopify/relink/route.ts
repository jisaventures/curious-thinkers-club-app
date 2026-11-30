import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { shopifyCookieSecure } from "@/lib/shopify/config";
import { SHOP_RELINK_COOKIE, safeReturnTo } from "@/lib/shopify/session-store";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const jar = await cookies();
  if (jar.get(SHOP_RELINK_COOKIE)?.value === "1") {
    return NextResponse.redirect(`${siteUrl()}${returnTo}`);
  }
  const response = NextResponse.redirect(`${siteUrl()}/auth/shopify/login?force=1&returnTo=${encodeURIComponent(returnTo)}`);
  response.cookies.set(SHOP_RELINK_COOKIE, "1", {
    httpOnly: true,
    secure: shopifyCookieSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 30,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}
