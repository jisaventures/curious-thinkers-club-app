import { after } from "next/server";
import { AppShell } from "@/components/brand/shell";
import { requireAdult } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { refreshShopProfile } from "@/lib/shopify/sync-account";

export const dynamic = "force-dynamic";

export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const { account } = await requireAdult();
  if (!isDemoMode()) {
    after(() => {
      void refreshShopProfile(account.id).catch((error) => {
        const code = error instanceof ShopifyAuthError ? error.code : error instanceof Error ? error.message : "error";
        console.warn("[profile] refresh failed", { code });
      });
    });
  }
  return (
    <AppShell account={account} variant="parent">
      {children}
    </AppShell>
  );
}
