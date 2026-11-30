"use server";

import { redirect } from "next/navigation";
import { requireAdult } from "@/lib/auth/session";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { syncOwnedPacks } from "@/lib/shopify/sync-account";

export async function refreshMyPacks() {
  const { account } = await requireAdult();
  try {
    await syncOwnedPacks(account.id, "", true);
  } catch (error) {
    if (error instanceof ShopifyAuthError && error.code === "invalid_token") {
      redirect("/auth/shopify/login?returnTo=/my-packs");
    }
  }
  redirect("/my-packs");
}
