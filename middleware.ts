import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { startTimer } from "@/lib/timing";

export async function middleware(request: NextRequest) {
  const timer = startTimer("middleware");
  if (request.nextUrl.pathname === "/healthz") {
    timer.done();
    return NextResponse.next();
  }
  const forwarded = request.headers.get("x-forwarded-proto");
  if (process.env.NODE_ENV === "production" && forwarded === "http") {
    const url = request.nextUrl.clone();
    url.protocol = "https:";
    timer.done();
    return NextResponse.redirect(url, 308);
  }
  const path = request.nextUrl.pathname;
  if (path.startsWith("/auth/shopify") || path.startsWith("/api/shopify/webhooks")) {
    timer.done();
    return NextResponse.next();
  }
  const response = await updateSession(request);
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/html") && request.nextUrl.pathname === "/club") {
    response.headers.append("Link", "</brand/mascot-spy.webp>; rel=preload; as=image; type=image/webp; fetchpriority=high");
    response.headers.append("Link", "</brand/merch-banner.webp>; rel=preload; as=image; type=image/webp; fetchpriority=high");
  }
  timer.done();
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|videos/|auth/shopify|api/shopify/webhooks|healthz|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4)$).*)",
  ],
};
