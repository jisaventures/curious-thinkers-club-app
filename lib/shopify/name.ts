export type ShopName = {
  firstName?: string | null;
  displayName?: string | null;
  defaultAddress?: { firstName?: string | null } | null;
};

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

/** Shopify first name, then the checkout address, then the first word of the display name. */
export function pickFirstName(customer: ShopName) {
  return usable(customer.firstName) ?? usable(customer.defaultAddress?.firstName) ?? usable(customer.displayName) ?? null;
}
