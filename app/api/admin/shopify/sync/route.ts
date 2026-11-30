import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { syncAllShopifyPacks } from "@/lib/shopify/pack-sync";
import { syncOwnedPacks } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  await requireAdmin();
  const catalog = await syncAllShopifyPacks();
  const admin = createAdminClient();
  const sessions = await admin.from("shopify_customer_sessions").select("account_id");
  let accounts = 0;
  for (const row of sessions.data ?? []) {
    await syncOwnedPacks(row.account_id, "", true);
    accounts += 1;
  }
  return NextResponse.json({ ok: catalog.ok, code: catalog.code, packs: catalog.count, accounts });
}
