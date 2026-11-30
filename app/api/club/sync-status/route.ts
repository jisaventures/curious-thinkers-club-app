import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const { user } = await requireUser();
  if (!user) return NextResponse.json({ syncing: false, syncedAt: null, count: 0 }, { status: 401 });
  const admin = createAdminClient();
  const [session, packs] = await Promise.all([
    admin.from("shopify_customer_sessions").select("synced_at").eq("account_id", user.id).maybeSingle(),
    admin.from("shopify_owned_packs").select("handle", { count: "exact", head: true }).eq("account_id", user.id),
  ]);
  const syncedAt = session.data?.synced_at ?? null;
  const age = syncedAt ? Date.now() - Date.parse(syncedAt) : Number.POSITIVE_INFINITY;
  return NextResponse.json({
    syncing: !syncedAt || age > 5 * 60 * 1000,
    syncedAt,
    count: packs.count ?? 0,
  });
}
