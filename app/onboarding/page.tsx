import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/wizard";
import { AppShell } from "@/components/brand/shell";
import { requireUser } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/mode";
import { firstNameFromShopAccount, locationFromShopifyAddress } from "@/lib/auth/shopify";
import { demoAccountFromCookie } from "@/lib/demo/view";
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
  await Promise.race([
    refreshShopProfile(user.id).catch((error) => {
      console.warn(`Shopify name refresh failed (${error instanceof Error ? error.name : "error"}).`);
    }),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  const { data: fresh } = supabase
    ? await supabase.from("accounts").select("display_name, is_adult_confirmed").eq("id", user.id).maybeSingle()
    : { data: null };
  const adult = fresh?.is_adult_confirmed ?? account?.is_adult_confirmed;
  if (adult) redirect("/club");
  return (
    <AppShell account={account} hideShop centered onboarding>
      <OnboardingWizard shopFirstName={firstNameFromShopAccount(fresh?.display_name ?? account?.display_name)} shopLocation={locationFromShopifyAddress(null)} />
    </AppShell>
  );
}
