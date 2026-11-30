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
