import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isDemoMode } from "@/lib/demo/mode";
import { SHOP_RELINK_COOKIE, relinkAction, relinkHref } from "@/lib/shopify/session-store";
import { needsRelink } from "@/lib/shopify/sync-account";

export async function redirectIfShopRelink(accountId: string, returnTo: string) {
  if (isDemoMode()) return false;
  const jar = await cookies();
  let relink = false;
  try {
    relink = await needsRelink(accountId);
  } catch {
    relink = false;
  }
  if (relinkAction({ needsRelink: relink, alreadyAttempted: jar.get(SHOP_RELINK_COOKIE)?.value === "1" }) === "signin") {
    redirect(relinkHref(returnTo));
  }
  return relink;
}
