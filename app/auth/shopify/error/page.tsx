import Link from "next/link";
import { AppShell } from "@/components/brand/shell";

const copy: Record<string, string> = {
  denied: "Sign-in didn't complete. You can try again whenever you're ready.",
  state: "That sign-in link has expired. Please start again.",
  email: "Shopify didn't confirm an email address for this account, so we couldn't open the club.",
  expired: "That sign-in code had already been used. Please start again.",
  config: "Shop sign-in isn't configured yet. Please try again later.",
  token: "Sign-in didn't complete. Please try again.",
};

export default async function ShopifyErrorPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  const message = copy[reason ?? ""] ?? copy.token;
  return (
    <AppShell account={null}>
      <div className="mx-auto max-w-lg py-8">
        <h1 className="font-display text-4xl text-[#17352A]">Sign-in did not complete</h1>
        <p className="mt-3 text-[#3d5348]">{message}</p>
        <Link href="/auth/shopify/login" className="mt-6 inline-flex rounded-full bg-[#306A51] px-5 py-3 font-bold text-white no-underline shadow-[0_4px_0_#17352A]">
          Try again
        </Link>
      </div>
    </AppShell>
  );
}
