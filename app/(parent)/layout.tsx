import { after } from "next/server";
import { AppShell } from "@/components/brand/shell";
import { requireAdult } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { refreshShopProfile } from "@/lib/shopify/sync-account";

export const dynamic = "force-dynamic";

export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const { account } = await requireAdult();
  if (!isDemoMode()) {
    after(() => {
      void refreshShopProfile(account.id).catch((error) => {
        console.warn(`Shopify name refresh failed (${error instanceof Error ? error.name : "error"}).`);
      });
    });
  }
  return (
    <AppShell account={account} variant="parent">
      {children}
    </AppShell>
  );
}
