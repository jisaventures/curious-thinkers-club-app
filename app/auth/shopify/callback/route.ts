import { NextResponse } from "next/server";
import { openingClubHtml } from "@/lib/shopify/opening-page";
import { startTimer } from "@/lib/timing";

export function GET(request: Request) {
  const timer = startTimer("interstitial");
  const url = new URL(request.url);
  const next = `/auth/shopify/complete${url.search}`;
  timer.done();
  return new NextResponse(openingClubHtml(next), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
