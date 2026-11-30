export {
  catalogPackId,
  dashboardOwnedPacks,
  groupOrders,
  mapOwnedPacks,
  summarizeOrders,
} from "./pack-link";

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

export type CatalogPackRow = {
  id: string;
  slug: string;
  title: string | null;
  shopify_product_id: string | null;
  shopify_handle?: string | null;
};

export type GroupOrder = {
  id: string;
  name: string;
  createdAt: string | null;
  status: string;
  packs: string[];
};
