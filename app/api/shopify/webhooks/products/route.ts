import { NextResponse } from "next/server";
import { shopifyConfig } from "@/lib/env";
import { verifyShopifyHmac } from "@/lib/shopify/hmac";
import { shopifyProductFromWebhook } from "@/lib/shopify/pack-link";
import { savePack, unpublishPack } from "@/lib/shopify/pack-sync";

export async function POST(request: Request) {
  const secret = shopifyConfig().webhookSecret;
  const raw = await request.text();
  const header = request.headers.get("x-shopify-hmac-sha256");
  if (!verifyShopifyHmac(raw, header, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  const topic = request.headers.get("x-shopify-topic") ?? "";
  let body: Parameters<typeof shopifyProductFromWebhook>[0] = {};
  try {
    body = JSON.parse(raw) as Parameters<typeof shopifyProductFromWebhook>[0];
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (topic === "products/delete") {
    if (body.id != null) await unpublishPack(String(body.id));
    return NextResponse.json({ ok: true, deleted: true });
  }
  const product = shopifyProductFromWebhook(body);
  if (!product) return NextResponse.json({ ok: true, skipped: true });
  const saved = await savePack(product);
  return NextResponse.json({ ok: true, saved: saved.saved, packId: saved.packId });
}
