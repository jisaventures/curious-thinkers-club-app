import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { shopifyCustomerEnv } from "@/lib/shopify/config";
import { revokeRefreshToken } from "@/lib/shopify/customer-api";
import { shopifyDiscovery } from "@/lib/shopify/discovery";
import { shopifyLogoutMaterial } from "@/lib/shopify/sync-account";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const appBase = shopifyCustomerEnv().appBaseUrl || siteUrl();
  if (origin && origin !== appBase && origin !== siteUrl()) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let idToken: string | null = null;
  if (user) {
    const material = await shopifyLogoutMaterial(user.id).catch(() => null);
    if (material?.refreshToken) await revokeRefreshToken(material.refreshToken);
    idToken = material?.idToken ?? null;
  }
  await supabase.auth.signOut();
  if (!idToken) return NextResponse.redirect(`${siteUrl()}/`, { status: 303 });
  const discovery = await shopifyDiscovery();
  const logout = new URL(discovery.endSessionEndpoint);
  logout.searchParams.set("id_token_hint", idToken);
  logout.searchParams.set("post_logout_redirect_uri", `${appBase}/`);
  return NextResponse.redirect(logout, { status: 303 });
}
