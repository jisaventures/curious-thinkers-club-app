import { DemoLogin } from "@/app/login/magic-link-form";
import { AppShell } from "@/components/brand/shell";
import { demoLoginEnabled, shopUrl } from "@/lib/env";
import { isDemoMode } from "@/lib/demo/mode";

function safeReturnTo(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return "";
  return value;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  const next = safeReturnTo(returnTo);
  const signIn = next ? `/auth/shopify/login?returnTo=${encodeURIComponent(next)}` : "/auth/shopify/login";
  const demo = isDemoMode() || demoLoginEnabled();

  return (
    <AppShell account={null} loginPage>
      <div className="mx-auto w-full max-w-[440px] shrink-0 rounded-[28px] bg-white p-10 shadow-[0_18px_50px_rgba(23,53,42,0.08)]">
        <img src="/brand/bulb.png" alt="" width={103} height={160} className="mx-auto h-14 w-auto" />
        <h1 className="mt-6 text-center font-display text-3xl text-[#17352A]">Welcome back</h1>
        <p className="mt-2 text-center font-sans text-sm leading-relaxed text-[#5e7266]">
          Sign in with your Curious Thinkers Club shop account to see your packs.
        </p>
        <a
          href={signIn}
          className="mt-8 flex h-[52px] w-full items-center justify-center rounded-full bg-[#306A51] font-sans text-base font-bold text-white no-underline"
        >
          Sign in with Curious Thinkers Club
        </a>
        <p className="mt-4 text-center font-sans text-sm text-[#5e7266]">
          New here?{" "}
          <a href={shopUrl()} className="font-bold text-[#306A51] underline">
            Shop the packs
          </a>
        </p>
        {demo && <DemoLogin />}
      </div>
    </AppShell>
  );
}
