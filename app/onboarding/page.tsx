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
import { loadCustomerCore, ShopifyAuthError } from "@/lib/shopify/customer-api";
import { pickFirstName, welcomeFirstName, type ShopName } from "@/lib/shopify/name";
import { redirectIfShopRelink } from "@/lib/shopify/relink-redirect";
import { accessTokenFor, refreshShopProfile } from "@/lib/shopify/sync-account";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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

  const { user, account } = await requireUser();
  if (!user) redirect("/login");
  const admin = createAdminClient();
  const opened = await admin.from("accounts").select("display_name, is_adult_confirmed").eq("id", user.id).maybeSingle();
  let displayName = opened.data?.display_name ?? account?.display_name;
  let adult = opened.data?.is_adult_confirmed ?? account?.is_adult_confirmed;
  let shopName: string | null = null;
  if (!firstNameFromShopAccount(displayName)) {
    await refreshShopProfile(user.id).catch(logProfileFailure);
    const saved = await admin.from("accounts").select("display_name, is_adult_confirmed").eq("id", user.id).maybeSingle();
    displayName = saved.data?.display_name ?? displayName;
    adult = saved.data?.is_adult_confirmed ?? adult;
    if (!firstNameFromShopAccount(displayName)) shopName = await profileFirstName(user.id);
  } else {
    after(() => {
      void refreshShopProfile(user.id).catch(logProfileFailure);
    });
  }
  if (adult) redirect("/club");
  const shopFirstName = welcomeFirstName(displayName, shopName);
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

async function profileFirstName(accountId: string) {
  try {
    const { accessToken } = await accessTokenFor(accountId);
    const core = await loadCustomerCore(accessToken);
    const customer = core.customer;
    const shop: ShopName = {
      firstName: customer.firstName,
      displayName: customer.displayName,
      defaultAddress: customer.defaultAddress,
      addresses: customer.addresses?.nodes ?? [],
      orders: customer.orders?.nodes ?? [],
    };
    return pickFirstName(shop).name;
  } catch (error) {
    logProfileFailure(error);
    return null;
  }
}
