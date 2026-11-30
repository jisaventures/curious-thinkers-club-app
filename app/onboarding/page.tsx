import { cookies } from "next/headers";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/wizard";
import { AppShell } from "@/components/brand/shell";
import { requireUser } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { firstNameFromShopAccount, locationFromShopifyAddress } from "@/lib/auth/shopify";
import { demoAccountFromCookie } from "@/lib/demo/view";
import { NameRefresh } from "@/components/onboarding/name-refresh";
import { ShopifyAuthError } from "@/lib/shopify/customer-api";
import { redirectIfShopRelink } from "@/lib/shopify/relink-redirect";
import { refreshShopProfile } from "@/lib/shopify/sync-account";

export default async function OnboardingPage() {
  if (isDemoMode()) {
    const jar = await cookies();
    const account = demoAccountFromCookie(jar.get("ctc_demo_persona")?.value);
    if (account?.is_adult_confirmed) redirect(account.role === "admin" ? "/admin" : "/club");
    return (
      <AppShell account={null} hideShop centered onboarding>
        <OnboardingWizard shopFirstName={firstNameFromShopAccount(account?.display_name)} shopLocation={locationFromShopifyAddress(null)} />
      </AppShell>
    );
  }

  const { user, account, supabase } = await requireUser();
  if (!user) redirect("/login");
  const storedName = firstNameFromShopAccount(account?.display_name);
  let displayName = account?.display_name;
  let adult = account?.is_adult_confirmed;
  if (!storedName) {
    await Promise.race([
      refreshShopProfile(user.id).catch(logProfileFailure),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);
    if (supabase) {
      const fresh = await supabase.from("accounts").select("display_name, is_adult_confirmed").eq("id", user.id).maybeSingle();
      displayName = fresh.data?.display_name ?? displayName;
      adult = fresh.data?.is_adult_confirmed ?? adult;
    }
  } else {
    after(() => {
      void refreshShopProfile(user.id).catch(logProfileFailure);
    });
  }
  if (adult) redirect("/club");
  const shopFirstName = firstNameFromShopAccount(displayName);
  const relink = await redirectIfShopRelink(user.id, "/onboarding");
  return (
    <AppShell account={account} hideShop centered onboarding>
      {!shopFirstName && <NameRefresh />}
      {relink && (
        <p className="mb-4 text-center text-sm text-[#5e7266]">
          <a className="font-bold text-[#306A51] underline" href="/auth/shopify/login?force=1&returnTo=/onboarding">
            Refresh my details from the shop
          </a>
        </p>
      )}
      <OnboardingWizard shopFirstName={shopFirstName} shopLocation={locationFromShopifyAddress(null)} />
    </AppShell>
  );
}

function logProfileFailure(error: unknown) {
  const code = error instanceof ShopifyAuthError ? error.code : error instanceof Error ? error.message : "error";
  console.warn("[profile] refresh failed", { code });
}
