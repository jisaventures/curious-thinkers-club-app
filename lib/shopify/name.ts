export type NameSource = "profile" | "defaultAddress" | "addresses" | "orderBilling" | "orderShipping" | "displayName" | "none";

export type ShopName = {
  firstName?: string | null;
  displayName?: string | null;
  defaultAddress?: { firstName?: string | null } | null;
  addresses?: Array<{ firstName?: string | null } | null> | null;
  orders?: Array<{
    billingAddress?: { firstName?: string | null } | null;
    shippingAddress?: { firstName?: string | null } | null;
  } | null> | null;
};

export type PickedName = { name: string | null; source: NameSource };

function looksLikeEmail(value: string) {
  return value.includes("@");
}

/** First word, accents removed, characters the name rule rejects dropped, at most 40 characters. */
export function cleanFirstName(value: string) {
  const word = value.trim().split(/\s+/)[0] ?? "";
  const plain = word.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return plain.replace(/[^A-Za-z'\-]/g, "").slice(0, 40);
}

const FIRST_NAME = /^[A-Za-z][A-Za-z '\-]{0,39}$/;

function usable(value: string | null | undefined) {
  if (!value || looksLikeEmail(value)) return null;
  const cleaned = cleanFirstName(value);
  if (!cleaned || cleaned.toLowerCase() === "friend") return null;
  return FIRST_NAME.test(cleaned) ? cleaned : null;
}

/** Stored display name, or null when it is missing, invalid, or the placeholder Friend. */
export function firstNameFromShopAccount(displayName: string | null | undefined) {
  const name = displayName?.trim() ?? "";
  if (!name || name.toLowerCase() === "friend") return null;
  return FIRST_NAME.test(name) ? name : null;
}

/** Welcome line: the stored name, or the Shopify profile name when the stored one is Friend. */
export function welcomeFirstName(storedDisplayName: string | null | undefined, shopFirstName: string | null | undefined) {
  return firstNameFromShopAccount(storedDisplayName) ?? firstNameFromShopAccount(shopFirstName);
}

/** Whether to overwrite accounts.display_name for this signed-in account. Friend is always replaced. */
export function nameSavePlan(input: {
  pickedName: string | null;
  pickedSource: NameSource;
  storedDisplayName: string | null | undefined;
  adult: boolean;
}) {
  const existing = firstNameFromShopAccount(input.storedDisplayName);
  if (!input.pickedName) return { writeName: false, name: existing };
  if (input.adult && input.pickedSource !== "profile") return { writeName: false, name: existing };
  return { writeName: existing !== input.pickedName, name: input.pickedName };
}

export type AccountProfileRow = {
  id: string;
  display_name: string;
  shopify_customer_id: string | null;
};

/**
 * Apply a profile save to the signed-in account id.
 * A customer gid already stored on a different account is cleared, then written here.
 */
export function applyAccountProfile<T extends AccountProfileRow>(
  rows: T[],
  accountId: string,
  profile: { name: string | null; source: NameSource; customerGid: string },
  adult: boolean,
): T[] {
  const row = rows.find((item) => item.id === accountId);
  if (!row) return rows;
  const plan = nameSavePlan({
    pickedName: profile.name,
    pickedSource: profile.source,
    storedDisplayName: row.display_name,
    adult,
  });
  return rows.map((item) => {
    if (item.id === accountId) {
      return {
        ...item,
        display_name: plan.writeName && plan.name ? plan.name : item.display_name,
        shopify_customer_id: profile.customerGid || item.shopify_customer_id,
      };
    }
    if (profile.customerGid && item.shopify_customer_id === profile.customerGid) {
      return { ...item, shopify_customer_id: null };
    }
    return item;
  });
}

function firstUsable(values: Array<string | null | undefined>) {
  for (const value of values) {
    const name = usable(value);
    if (name) return name;
  }
  return null;
}

/** Shopify first name, then saved addresses, then the newest order address, then the display name. */
export function pickFirstName(customer: ShopName): PickedName {
  const profile = usable(customer.firstName);
  if (profile) return { name: profile, source: "profile" };
  const address = usable(customer.defaultAddress?.firstName);
  if (address) return { name: address, source: "defaultAddress" };
  const listed = firstUsable((customer.addresses ?? []).map((item) => item?.firstName));
  if (listed) return { name: listed, source: "addresses" };
  for (const order of customer.orders ?? []) {
    const billing = usable(order?.billingAddress?.firstName);
    if (billing) return { name: billing, source: "orderBilling" };
    const shipping = usable(order?.shippingAddress?.firstName);
    if (shipping) return { name: shipping, source: "orderShipping" };
  }
  const display = usable(customer.displayName);
  if (display) return { name: display, source: "displayName" };
  return { name: null, source: "none" };
}

export function inspectShopName(customer: ShopName) {
  const picked = pickFirstName(customer);
  return {
    hasProfileFirstName: Boolean(usable(customer.firstName)),
    hasDefaultAddressFirstName: Boolean(usable(customer.defaultAddress?.firstName)),
    hasAddressFirstName: (customer.addresses ?? []).some((item) => Boolean(usable(item?.firstName))),
    hasOrderBillingFirstName: (customer.orders ?? []).some((order) => Boolean(usable(order?.billingAddress?.firstName))),
    hasOrderShippingFirstName: (customer.orders ?? []).some((order) => Boolean(usable(order?.shippingAddress?.firstName))),
    chosenSource: picked.source,
  };
}
