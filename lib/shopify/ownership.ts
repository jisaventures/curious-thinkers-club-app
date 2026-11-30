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

/** Known packs match the product handle first. The product id is only used when the handle is missing or unknown. */
export function packForLine(input: { handle?: string | null; productId?: string | null }) {
  const handle = input.handle?.trim();
  if (handle) {
    const byHandle = packByHandle(handle);
    if (byHandle) return byHandle;
  }
  return packByProductId(input.productId);
}

export function packByHandle(handle: string) {
  return QUEST_PACKS.find((pack) => pack.handle === handle) ?? null;
}

export type ShopLine = {
  handle?: string | null;
  productId: string | null;
  productType: string | null;
  refundableQuantity: number;
};

export type ShopOrder = {
  name: string;
  processedAt: string | null;
  cancelledAt: string | null;
  financialStatus: string | null;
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

const PROCESSING = new Set(["PENDING", "AUTHORIZED"]);

export function mapProcessingPacks(orders: ShopOrder[]): string[] {
  const handles = new Set<string>();
  for (const order of orders) {
    if (order.cancelledAt || !PROCESSING.has(order.financialStatus ?? "")) continue;
    for (const line of order.lineItems) {
      if (isExcludedProduct(line)) continue;
      const pack = packForLine(line);
      if (pack && line.productType === pack.productType) handles.add(pack.handle);
    }
  }
  return [...handles];
}

export function mapOwnedPacks(orders: ShopOrder[], warn: (message: string) => void = () => {}): OwnedPack[] {
  const owned = new Map<string, OwnedPack>();

  for (const order of orders) {
    if (order.cancelledAt) continue;
    const status = order.financialStatus ?? "";
    if (!UNLOCKING.has(status)) continue;

    for (const line of order.lineItems) {
      const productId = line.productId;
      if (isExcludedProduct(line)) continue;
      if (status === "PARTIALLY_REFUNDED" && line.refundableQuantity <= 0) continue;

      const pack = packForLine(line);
      if (!pack) {
        if (line.productType && PACK_TYPES.has(line.productType)) {
          warn(`Unknown Questbook product ${productId}`);
        }
        continue;
      }
      if (line.productType !== pack.productType) continue;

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
