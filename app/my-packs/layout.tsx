import { AppShell } from "@/components/brand/shell";
import { requireAdult } from "@/lib/auth/session";
import { redirectIfShopRelink } from "@/lib/shopify/relink-redirect";

export const dynamic = "force-dynamic";

export default async function MyPacksLayout({ children }: { children: React.ReactNode }) {
  const { account } = await requireAdult();
  const relink = await redirectIfShopRelink(account.id, "/club");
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
