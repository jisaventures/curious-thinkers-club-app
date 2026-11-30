export type QuestPack = {
  handle: string;
  productId: string;
  productType: "Questbook" | "Free Questbook";
  title: string;
};

export const QUEST_PACKS: QuestPack[] = [
  { handle: "ancient-egyptians", productId: "gid://shopify/Product/16749174555015", productType: "Questbook", title: "Ancient Egyptians" },
  { handle: "pirate-adventure", productId: "gid://shopify/Product/16749176979847", productType: "Questbook", title: "Pirate Adventure" },
  { handle: "knights-and-castles", productId: "gid://shopify/Product/16749176390023", productType: "Questbook", title: "Knights and Castles" },
  { handle: "inventor-for-a-day", productId: "gid://shopify/Product/16749176258951", productType: "Questbook", title: "Inventor for a Day" },
  { handle: "robot-workshop", productId: "gid://shopify/Product/16749176816007", productType: "Questbook", title: "Robot Workshop" },
  { handle: "my-first-shop", productId: "gid://shopify/Product/16749176586631", productType: "Questbook", title: "My First Shop" },
  { handle: "comic-creator", productId: "gid://shopify/Product/16749174653319", productType: "Questbook", title: "Comic Creator" },
  { handle: "rainforest-explorers", productId: "gid://shopify/Product/16749176684935", productType: "Questbook", title: "Rainforest Explorers" },
  { handle: "secret-agent-training", productId: "gid://shopify/Product/16749177012615", productType: "Questbook", title: "Secret Agent Training" },
  { handle: "build-a-fort", productId: "gid://shopify/Product/16749174620551", productType: "Questbook", title: "Build a Fort" },
  { handle: "dino-dig", productId: "gid://shopify/Product/16749174718855", productType: "Questbook", title: "Dino Dig" },
  { handle: "ocean-explorers", productId: "gid://shopify/Product/16749176783239", productType: "Questbook", title: "Ocean Explorers" },
  { handle: "garden-scientists", productId: "gid://shopify/Product/16749176095111", productType: "Questbook", title: "Garden Scientists" },
  { handle: "space-explorers", productId: "gid://shopify/Product/16749177209223", productType: "Questbook", title: "Space Explorers" },
  { handle: "free-mini-quest", productId: "gid://shopify/Product/16749174817159", productType: "Free Questbook", title: "Free Mini Quest" },
];

export const EXCLUDED_HANDLES = new Set(["printed-a4-workbook", "extra-donation-to-united-world-schools"]);

export const EXCLUDED_PRODUCT_IDS = new Set([
  "gid://shopify/Product/16749176521095",
  "gid://shopify/Product/16749174784391",
]);

const byProductId = new Map(QUEST_PACKS.map((pack) => [pack.productId, pack]));

function productGid(productId: string | null | undefined) {
  if (!productId) return "";
  const numeric = productId.match(/(\d+)$/)?.[1];
  if (!numeric) return productId;
  return `gid://shopify/Product/${numeric}`;
}

export function packByProductId(productId: string | null | undefined) {
  if (!productId) return null;
  return byProductId.get(productId) ?? byProductId.get(productGid(productId)) ?? null;
}

export function isExcludedProduct(input: { handle?: string | null; productId?: string | null }) {
  const handle = input.handle?.trim();
  if (handle && EXCLUDED_HANDLES.has(handle)) return true;
  const gid = productGid(input.productId);
  return Boolean(gid && EXCLUDED_PRODUCT_IDS.has(gid));
}

/** Known packs match the product handle, then the product id, then the catalog title. */
export function packForLine(input: { handle?: string | null; productId?: string | null; title?: string | null }) {
  const handle = input.handle?.trim();
  if (handle) {
    const byHandle = packByHandle(handle);
    if (byHandle) return byHandle;
  }
  const byId = packByProductId(input.productId);
  if (byId) return byId;
  const title = input.title?.trim().toLowerCase();
  if (!title) return null;
  return QUEST_PACKS.find((pack) => pack.title.toLowerCase() === title) ?? null;
}

export function packByHandle(handle: string) {
  return QUEST_PACKS.find((pack) => pack.handle === handle) ?? null;
}

export type ShopLine = {
  handle?: string | null;
  title?: string | null;
  productId: string | null;
  productType: string | null;
  refundableQuantity: number | null;
};

export type ShopOrder = {
  name: string;
  processedAt: string | null;
  cancelledAt: string | null;
  financialStatus: string | null;
  totalAmount?: string | null;
  lineItems: ShopLine[];
};

export type OwnedPack = {
  handle: string;
  productId: string;
  orderName: string;
  ownedSince: string | null;
};

const UNLOCKING = new Set(["PAID", "PARTIALLY_REFUNDED", "PARTIALLY_PAID"]);
const PACK_TYPES = new Set(["Questbook", "Free Questbook"]);
const CLOSED = new Set(["REFUNDED", "VOIDED", "EXPIRED"]);
const PROCESSING = new Set(["PENDING", "AUTHORIZED"]);

function orderStatus(order: ShopOrder) {
  return (order.financialStatus ?? "").trim().toUpperCase();
}

function zeroTotal(order: ShopOrder) {
  if (order.totalAmount == null || order.totalAmount === "") return false;
  const amount = Number(order.totalAmount);
  return Number.isFinite(amount) && amount <= 0;
}

/** Paid orders unlock. A £0 order unlocks too, including when the shop leaves it pending. */
export function orderUnlocksPack(order: ShopOrder, pack: QuestPack) {
  if (order.cancelledAt) return false;
  const status = orderStatus(order);
  if (CLOSED.has(status)) return false;
  if (pack.productType === "Free Questbook" || zeroTotal(order)) return true;
  return UNLOCKING.has(status) || status === "";
}

export function mapProcessingPacks(orders: ShopOrder[]): string[] {
  const handles = new Set<string>();
  for (const order of orders) {
    if (order.cancelledAt || !PROCESSING.has(orderStatus(order))) continue;
    for (const line of order.lineItems) {
      if (isExcludedProduct(line)) continue;
      const pack = packForLine(line);
      if (!pack || orderUnlocksPack(order, pack)) continue;
      handles.add(pack.handle);
    }
  }
  return [...handles];
}

export function mapOwnedPacks(orders: ShopOrder[], warn: (message: string) => void = () => {}): OwnedPack[] {
  const owned = new Map<string, OwnedPack>();

  for (const order of orders) {
    if (order.cancelledAt) continue;
    const status = orderStatus(order);

    for (const line of order.lineItems) {
      const productId = line.productId;
      if (isExcludedProduct(line)) continue;
      if (status === "PARTIALLY_REFUNDED" && line.refundableQuantity != null && line.refundableQuantity <= 0) continue;

      const pack = packForLine(line);
      if (!pack) {
        if (line.productType && PACK_TYPES.has(line.productType)) {
          warn(`Unknown Questbook product ${productId}`);
        }
        continue;
      }
      if (!orderUnlocksPack(order, pack)) continue;

      const current = owned.get(pack.handle);
      const since = order.processedAt;
      if (!current || (since && (!current.ownedSince || since < current.ownedSince))) {
        owned.set(pack.handle, {
          handle: pack.handle,
          productId: pack.productId,
          orderName: order.name,
          ownedSince: since,
        });
      }
    }
  }

  return [...owned.values()];
}

export type CatalogPackRow = {
  id: string;
  slug: string;
  title: string | null;
  shopify_product_id: string | null;
};

const CLUB_SLUGS: Record<string, string[]> = {
  "pirate-adventure": ["pirate-adventure", "be-a-pirate-for-the-day"],
  "ancient-egyptians": ["ancient-egyptians", "be-an-egyptian-explorer"],
  "knights-and-castles": ["knights-and-castles", "be-a-knight-for-the-day"],
  "secret-agent-training": ["secret-agent-training", "become-a-spy"],
  "space-explorers": ["space-explorers", "be-a-space-explorer"],
};

const CLUB_TITLES: Record<string, string[]> = {
  "pirate-adventure": ["pirate adventure", "be a pirate for the day"],
  "ancient-egyptians": ["ancient egyptians", "be an egyptian explorer"],
  "knights-and-castles": ["knights and castles", "be a knight for the day"],
  "secret-agent-training": ["secret agent training", "become a spy"],
  "space-explorers": ["space explorers", "be a space explorer"],
};

/** Club pack row for a Shopify pack: slug, product id, then the club title. */
export function catalogPackId(owned: OwnedPack, rows: CatalogPackRow[]) {
  const numeric = owned.productId.match(/(\d+)$/)?.[1] ?? "";
  const slugs = new Set([owned.handle, ...(CLUB_SLUGS[owned.handle] ?? [])]);
  const titles = new Set((CLUB_TITLES[owned.handle] ?? [packByHandle(owned.handle)?.title ?? ""]).map((title) => title.trim().toLowerCase()).filter(Boolean));
  const row = rows.find((item) => slugs.has(item.slug))
    ?? rows.find((item) => item.shopify_product_id === owned.productId || (numeric !== "" && item.shopify_product_id === numeric))
    ?? rows.find((item) => titles.has(item.title?.trim().toLowerCase() ?? ""));
  return row?.id ?? null;
}

export function dashboardOwnedPacks(input: {
  ownership: Array<{ pack_id: string; granted_at?: string | null }>;
  shopPacks: Array<{ handle: string; product_id: string | null; owned_since?: string | null }>;
  packs: CatalogPackRow[];
}) {
  const byId = new Map<string, string | null>();
  for (const row of input.ownership) byId.set(row.pack_id, row.granted_at ?? null);
  for (const row of input.shopPacks) {
    const packId = catalogPackId({
      handle: row.handle,
      productId: row.product_id ?? "",
      orderName: "",
      ownedSince: row.owned_since ?? null,
    }, input.packs);
    if (!packId || byId.has(packId)) continue;
    byId.set(packId, row.owned_since ?? null);
  }
  return [...byId.entries()].map(([pack_id, granted_at]) => ({ pack_id, granted_at }));
}

export type GroupOrder = {
  id: string;
  name: string;
  createdAt: string | null;
  status: string;
  packs: string[];
};

/** Order number, date, pack titles and status. No email, address, or price. */
export function groupOrders(orders: ShopOrder[]): GroupOrder[] {
  return orders.map((order) => ({
    id: order.name,
    name: order.name,
    createdAt: order.processedAt,
    status: order.cancelledAt ? "cancelled" : (order.financialStatus ?? "unknown").toLowerCase(),
    packs: [...new Set(order.lineItems.flatMap((line) => {
      const pack = packForLine(line);
      return pack ? [pack.title] : [];
    }))],
  }));
}

/** Counts and unmatched product ids only. Order names and customer details stay out. */
export function summarizeOrders(orders: ShopOrder[]) {
  const handles = new Set<string>();
  const productIds = new Set<string>();
  let lineItemsFound = 0;
  for (const order of orders) {
    for (const line of order.lineItems) {
      lineItemsFound += 1;
      if (isExcludedProduct(line) || packForLine(line)) continue;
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
