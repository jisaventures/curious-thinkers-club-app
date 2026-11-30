export type PackTypeConfig = {
  /** Extra product types that are packs even when they do not contain the match word. */
  packTypes: string[];
  /** Product types that are never packs, even if the name also contains the match word. */
  blockedTypes: string[];
  /** A product type that contains this word is a pack. */
  match: string;
};

export type ShopifyProduct = {
  id: string;
  handle: string;
  title: string;
  productType: string | null;
  status: string | null;
  imageUrl: string | null;
};

export type CatalogPack = {
  id: string;
  slug: string;
  title: string | null;
  shopify_product_id: string | null;
  shopify_handle: string | null;
};

export type PackDraft = {
  slug: string;
  title: string;
  theme: string;
  age_min: number;
  age_max: number;
  duration_minutes: number;
  duration_label: string;
  blurb: string;
  cover_tone: "bottle";
  shopify_product_id: string;
  shopify_handle: string;
  shopify_image_url: string | null;
  shopify_status: string | null;
  published: boolean;
  free: boolean;
  price_pence: number;
  step_count: number;
};

const CLOSED = new Set(["REFUNDED", "VOIDED", "EXPIRED"]);
const PAID = new Set(["PAID", "PARTIALLY_PAID", "PARTIALLY_REFUNDED"]);

export function packTypeConfigFromEnv(env: Record<string, string | undefined> = process.env): PackTypeConfig {
  return {
    packTypes: splitList(env.SHOPIFY_PACK_TYPES || "Questbook"),
    blockedTypes: splitList(env.SHOPIFY_NON_PACK_TYPES || "Donation,Printed Workbook"),
    match: (env.SHOPIFY_PACK_TYPE_MATCH || "Questbook").trim() || "Questbook",
  };
}

function splitList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function isPackType(productType: string | null | undefined, config: PackTypeConfig) {
  const value = (productType ?? "").trim().toLowerCase();
  if (!value) return false;
  if (config.blockedTypes.some((blocked) => value.includes(blocked.trim().toLowerCase()))) return false;
  if (config.match && value.includes(config.match.trim().toLowerCase())) return true;
  return config.packTypes.some((allowed) => value === allowed.trim().toLowerCase());
}

export function productGid(id: string | number | null | undefined) {
  const raw = String(id ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("gid://")) return raw;
  const numeric = raw.match(/(\d+)$/)?.[1];
  return numeric ? `gid://shopify/Product/${numeric}` : raw;
}

function sameProduct(left: string | null | undefined, right: string | null | undefined) {
  const a = productGid(left);
  const b = productGid(right);
  return Boolean(a) && a === b;
}

export function clubTitle(shopTitle: string) {
  const stripped = shopTitle.replace(/\s+questbook\s*$/i, "").trim();
  const title = (stripped || shopTitle.trim()).slice(0, 80);
  return title.length >= 2 ? title : "Quest";
}

export function packDraft(product: ShopifyProduct, config: PackTypeConfig): PackDraft | null {
  if (!product.handle.trim() || !isPackType(product.productType, config)) return null;
  const title = clubTitle(product.title);
  const status = (product.status ?? "").toLowerCase();
  return {
    slug: product.handle.trim().slice(0, 80),
    title,
    theme: "quest",
    age_min: 4,
    age_max: 10,
    duration_minutes: 120,
    duration_label: "About 2 hours",
    blurb: title.slice(0, 180),
    cover_tone: "bottle",
    shopify_product_id: productGid(product.id),
    shopify_handle: product.handle.trim(),
    shopify_image_url: product.imageUrl,
    shopify_status: product.status,
    published: status === "active" || status === "",
    free: (product.productType ?? "").toLowerCase().includes("free"),
    price_pence: 0,
    step_count: 0,
  };
}

export function matchCatalogPack(
  input: { productId?: string | null; handle?: string | null; title?: string | null },
  rows: CatalogPack[],
): { pack: CatalogPack; by: "id" | "handle" | "title" } | null {
  const byId = rows.find((row) => sameProduct(row.shopify_product_id, input.productId));
  if (byId) return { pack: byId, by: "id" };
  const handle = input.handle?.trim().toLowerCase();
  if (handle) {
    const byHandle = rows.find((row) => row.shopify_handle?.trim().toLowerCase() === handle || row.slug.trim().toLowerCase() === handle);
    if (byHandle) return { pack: byHandle, by: "handle" };
  }
  const title = input.title?.trim().toLowerCase();
  if (title) {
    const titled = rows.filter((row) => row.title?.trim().toLowerCase() === title || row.title?.trim().toLowerCase() === clubTitle(input.title ?? "").toLowerCase());
    if (titled.length === 1) return { pack: titled[0], by: "title" };
  }
  return null;
}

export function upsertPackRow<T extends CatalogPack>(rows: T[], draft: PackDraft, id: string): T[] {
  const existing = rows.find((row) => sameProduct(row.shopify_product_id, draft.shopify_product_id))
    ?? rows.find((row) => row.shopify_handle === draft.shopify_handle || row.slug === draft.slug);
  if (!existing) {
    return [...rows, { ...draft, id } as unknown as T];
  }
  return rows.map((row) => row.id === existing.id ? { ...row, ...draft, id: row.id } : row);
}

export type UnlockLine = {
  productId: string | null;
  handle: string | null;
  title: string | null;
  productType: string | null;
  orderName: string;
  ownedSince: string | null;
};

export function unlockLines(
  orders: Array<{
    name: string;
    processedAt: string | null;
    cancelledAt: string | null;
    financialStatus: string | null;
    totalAmount?: string | null;
    lineItems: Array<{ productId?: string | null; handle?: string | null; title?: string | null; productType?: string | null; refundableQuantity?: number | null }>;
  }>,
  config: PackTypeConfig,
): UnlockLine[] {
  const lines: UnlockLine[] = [];
  for (const order of orders) {
    if (order.cancelledAt) continue;
    const status = (order.financialStatus ?? "").trim().toUpperCase();
    if (CLOSED.has(status)) continue;
    const freeOrder = zeroTotal(order.totalAmount);
    const paid = PAID.has(status);
    if (!paid && !freeOrder) continue;
    for (const line of order.lineItems) {
      if (status === "PARTIALLY_REFUNDED" && line.refundableQuantity != null && line.refundableQuantity <= 0) continue;
      if (line.productType && !isPackType(line.productType, config)) continue;
      if (!line.productType && !freeOrder && !paid) continue;
      lines.push({
        productId: line.productId ? productGid(line.productId) : null,
        handle: line.handle?.trim() || null,
        title: line.title?.trim() || null,
        productType: line.productType ?? null,
        orderName: order.name,
        ownedSince: order.processedAt,
      });
    }
  }
  return lines;
}

function zeroTotal(amount: string | null | undefined) {
  if (amount == null || amount === "") return false;
  const value = Number(amount);
  return Number.isFinite(value) && value <= 0;
}

export function shopifyProductFromAdmin(node: {
  id?: string | null;
  handle?: string | null;
  title?: string | null;
  productType?: string | null;
  status?: string | null;
  featuredImage?: { url?: string | null } | null;
}): ShopifyProduct | null {
  if (!node.id || !node.handle) return null;
  return {
    id: productGid(node.id),
    handle: node.handle,
    title: node.title ?? node.handle,
    productType: node.productType ?? null,
    status: node.status ?? null,
    imageUrl: node.featuredImage?.url ?? null,
  };
}

export type OwnedPackLink = {
  handle: string;
  productId: string;
  orderName: string;
  ownedSince: string | null;
};

export function mapOwnedPacks(
  orders: Parameters<typeof unlockLines>[0],
  warn: (message: string) => void = () => {},
): OwnedPackLink[] {
  const config = packTypeConfigFromEnv();
  const owned = new Map<string, OwnedPackLink>();
  for (const line of unlockLines(orders, config)) {
    if (line.productType && !isPackType(line.productType, config)) continue;
    if (!line.productType) {
      warn(`Order line has no product type ${line.productId ?? line.handle ?? ""}`);
      continue;
    }
    const key = line.handle || line.productId || line.title || "";
    if (!key) continue;
    const current = owned.get(key);
    if (!current || (line.ownedSince && (!current.ownedSince || line.ownedSince < current.ownedSince))) {
      owned.set(key, {
        handle: line.handle || key,
        productId: line.productId || "",
        orderName: line.orderName,
        ownedSince: line.ownedSince,
      });
    }
  }
  return [...owned.values()];
}

export function catalogPackId(owned: { handle: string; productId: string }, rows: CatalogPack[]) {
  const matched = matchCatalogPack({ productId: owned.productId, handle: owned.handle }, rows);
  if (matched?.by === "title") console.warn("[packs] title match", { productId: owned.productId, handle: owned.handle });
  return matched?.pack.id ?? null;
}

export function dashboardOwnedPacks(input: {
  ownership: Array<{ pack_id: string; granted_at?: string | null }>;
  shopPacks: Array<{ handle: string; product_id: string | null; owned_since?: string | null }>;
  packs: CatalogPack[];
}) {
  const byId = new Map<string, string | null>();
  for (const row of input.ownership) byId.set(row.pack_id, row.granted_at ?? null);
  for (const row of input.shopPacks) {
    const packId = catalogPackId({ handle: row.handle, productId: row.product_id ?? "" }, input.packs);
    if (!packId || byId.has(packId)) continue;
    byId.set(packId, row.owned_since ?? null);
  }
  return [...byId.entries()].map(([pack_id, granted_at]) => ({ pack_id, granted_at }));
}

export function groupOrders(orders: Parameters<typeof unlockLines>[0]) {
  return orders.map((order) => ({
    id: order.name,
    name: order.name,
    createdAt: order.processedAt,
    status: order.cancelledAt ? "cancelled" : (order.financialStatus ?? "unknown").toLowerCase(),
    packs: [...new Set(order.lineItems.flatMap((line) => {
      const title = line.title?.trim();
      return title ? [title] : [];
    }))],
  }));
}

export function summarizeOrders(orders: Parameters<typeof unlockLines>[0]) {
  const config = packTypeConfigFromEnv();
  const handles = new Set<string>();
  const productIds = new Set<string>();
  let lineItemsFound = 0;
  for (const order of orders) {
    for (const line of order.lineItems) {
      lineItemsFound += 1;
      if (line.productType && isPackType(line.productType, config)) continue;
      if (line.handle?.trim()) handles.add(line.handle.trim());
      if (line.productId) productIds.add(productGid(line.productId));
    }
  }
  return {
    ordersFound: orders.length,
    lineItemsFound,
    matchedPacks: mapOwnedPacks(orders).length,
    unmatchedHandles: [...handles].slice(0, 20),
    unmatchedProductIds: [...productIds].slice(0, 20),
  };
}

export function shopifyProductFromWebhook(body: {
  id?: number | string | null;
  handle?: string | null;
  title?: string | null;
  product_type?: string | null;
  status?: string | null;
  image?: { src?: string | null } | null;
}): ShopifyProduct | null {
  if (body.id == null || !body.handle) return null;
  return {
    id: productGid(body.id),
    handle: body.handle,
    title: body.title ?? body.handle,
    productType: body.product_type ?? null,
    status: body.status ?? null,
    imageUrl: body.image?.src ?? null,
  };
}
