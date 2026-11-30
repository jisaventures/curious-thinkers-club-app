import { after } from "next/server";
import { AppShell } from "@/components/brand/shell";
import { requireAdult } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { redirectIfShopRelink } from "@/lib/shopify/relink-redirect";
import { refreshShopProfile } from "@/lib/shopify/sync-account";

export const dynamic = "force-dynamic";

export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const { account } = await requireAdult();
  const relink = isDemoMode() ? false : await redirectIfShopRelink(account.id, "/club");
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
      {relink && (
        <p className="mb-4 text-center text-sm text-[#5e7266]">
          <a className="font-bold text-[#306A51] underline" href="/auth/shopify/login?force=1&returnTo=/club">
            Refresh my details from the shop
          </a>
        </p>
      )}
      {children}
    </AppShell>
  );
}
