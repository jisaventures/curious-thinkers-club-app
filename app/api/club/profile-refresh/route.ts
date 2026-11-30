import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { refreshShopProfile } from "@/lib/shopify/sync-account";

export async function POST() {
  const { user } = await requireUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    await refreshShopProfile(user.id, { maxAgeMs: 0 });
  } catch (error) {
    const code = error instanceof ShopifyAuthError ? error.code : error instanceof Error ? error.message : "error";
    console.warn("[profile] refresh failed", { code });
    return NextResponse.json({ ok: false });
  }
  return NextResponse.json({ ok: true });
}
