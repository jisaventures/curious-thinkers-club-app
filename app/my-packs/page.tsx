import Link from "next/link";
import { redirect } from "next/navigation";
import { refreshMyPacks } from "@/app/my-packs/actions";
import { requireAdult } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { packByHandle } from "@/lib/shopify/catalog";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { syncOwnedPacks } from "@/lib/shopify/sync-account";
import { shopifyShopOrigin, shopUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export default async function MyPacksPage() {
  const { account } = await requireAdult();
  let notice: string | null = null;
  if (!isDemoMode()) {
    try {
      await syncOwnedPacks(account.id, "");
    } catch (error) {
      if (error instanceof ShopifyAuthError && error.code === "invalid_token") {
        redirect("/auth/shopify/login?returnTo=/my-packs");
      }
      notice = error instanceof ShopifyAuthError ? error.message : null;
    }
  }
  const packs = isDemoMode() ? [] : await loadOwned(account.id);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-[#17352A]">My Packs</h1>
          <p className="mt-1 text-[#3d5348]">Quest packs bought with your Curious Thinkers Club shop account.</p>
        </div>
        <a href={`${shopifyShopOrigin() || shopUrl()}/collections/all`} className="text-sm font-extrabold text-[#306A51]">
          Back to the shop
        </a>
      </div>
      {isDemoMode() ? (
        <p className="rounded-[22px] bg-white p-4 text-sm text-[#5e7266]">Demo mode uses the sample family. Open My Quests to see those packs.</p>
      ) : (
        <>
          {notice && <p className="rounded-[22px] bg-white p-4 text-sm text-[#5e7266]">{notice}</p>}
          <form action={refreshMyPacks}>
            <button type="submit" className="rounded-full bg-[#306A51] px-4 py-2 text-sm font-bold text-white shadow-[0_4px_0_#17352A]">
              Refresh my packs
            </button>
          </form>
          <div className="grid gap-3 sm:grid-cols-2">
            {packs.map((pack) => (
              <article key={pack.handle} className="rounded-[22px] bg-white p-4">
                <h2 className="font-display text-xl text-[#17352A]">{pack.title}</h2>
                <p className="mt-1 text-sm text-[#5e7266]">{pack.since}</p>
                {pack.status === "owned" ? (
                  <Link href={`/club/packs/${pack.handle}`} className="mt-3 inline-block text-sm font-extrabold text-[#306A51]">
                    Open
                  </Link>
                ) : (
                  <p className="mt-3 text-sm font-bold text-[#5e7266]">Processing. This pack is not unlocked yet.</p>
                )}
              </article>
            ))}
            {packs.length === 0 && <p className="text-[#5e7266]">No quest packs are unlocked on this shop account yet.</p>}
          </div>
          <form action="/auth/shopify/logout" method="post">
            <button type="submit" className="text-sm font-bold text-[#c44536]">
              Sign out
            </button>
          </form>
        </>
      )}
    </div>
  );
}

async function loadOwned(accountId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("shopify_owned_packs").select("handle, owned_since, status").eq("account_id", accountId).order("owned_since");
  return (data ?? []).map((row) => ({
    handle: row.handle as string,
    status: (row.status as string) || "owned",
    title: packByHandle(row.handle as string)?.title ?? (row.handle as string),
    since: row.status === "processing" ? "Payment still processing" : row.owned_since ? `Owned since ${new Date(row.owned_since as string).toLocaleDateString("en-GB")}` : "Owned",
  }));
}
