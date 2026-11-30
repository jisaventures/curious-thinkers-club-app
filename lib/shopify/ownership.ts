export type QuestPack = {
  handle: string;
  productId: string;
  productType: "Questbook" | "Free Questbook";
  title: string;
};

export const QUEST_PACKS: QuestPack[] = [
  { handle: "ancient-egyptians", productId: "gid://shopify/Product/15514454065226", productType: "Questbook", title: "Ancient Egyptians" },
  { handle: "pirate-adventure", productId: "gid://shopify/Product/15516581822538", productType: "Questbook", title: "Pirate Adventure" },
  { handle: "knights-and-castles", productId: "gid://shopify/Product/15516582019146", productType: "Questbook", title: "Knights and Castles" },
  { handle: "inventor-for-a-day", productId: "gid://shopify/Product/15516582117450", productType: "Questbook", title: "Inventor for a Day" },
  { handle: "robot-workshop", productId: "gid://shopify/Product/15516582215754", productType: "Questbook", title: "Robot Workshop" },
  { handle: "my-first-shop", productId: "gid://shopify/Product/15516582346826", productType: "Questbook", title: "My First Shop" },
  { handle: "comic-creator", productId: "gid://shopify/Product/15516582543434", productType: "Questbook", title: "Comic Creator" },
  { handle: "rainforest-explorers", productId: "gid://shopify/Product/15516582641738", productType: "Questbook", title: "Rainforest Explorers" },
  { handle: "secret-agent-training", productId: "gid://shopify/Product/15516582707274", productType: "Questbook", title: "Secret Agent Training" },
  { handle: "build-a-fort", productId: "gid://shopify/Product/15516582805578", productType: "Questbook", title: "Build a Fort" },
  { handle: "dino-dig", productId: "gid://shopify/Product/15516583034954", productType: "Questbook", title: "Dino Dig" },
  { handle: "ocean-explorers", productId: "gid://shopify/Product/15516583133258", productType: "Questbook", title: "Ocean Explorers" },
  { handle: "garden-scientists", productId: "gid://shopify/Product/15516583264330", productType: "Questbook", title: "Garden Scientists" },
  { handle: "space-explorers", productId: "gid://shopify/Product/15516583329866", productType: "Questbook", title: "Space Explorers" },
  { handle: "free-mini-quest", productId: "gid://shopify/Product/15519649628234", productType: "Free Questbook", title: "Free Mini Quest" },
];

export const EXCLUDED_PRODUCT_IDS = new Set([
  "gid://shopify/Product/15514454655050",
  "gid://shopify/Product/15520576536650",
]);

const byProductId = new Map(QUEST_PACKS.map((pack) => [pack.productId, pack]));

export function packByProductId(productId: string | null | undefined) {
  if (!productId) return null;
  return byProductId.get(productId) ?? null;
}

export function packByHandle(handle: string) {
  return QUEST_PACKS.find((pack) => pack.handle === handle) ?? null;
}

export type ShopLine = {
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
      if (!line.productId || EXCLUDED_PRODUCT_IDS.has(line.productId)) continue;
      const pack = packByProductId(line.productId);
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
      if (!productId || EXCLUDED_PRODUCT_IDS.has(productId)) continue;
      if (status === "PARTIALLY_REFUNDED" && line.refundableQuantity <= 0) continue;

      const pack = packByProductId(productId);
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
