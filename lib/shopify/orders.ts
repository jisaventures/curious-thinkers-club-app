import { z } from "zod";
import { isExcludedProduct, packForLine } from "@/lib/shopify/ownership";

export const orderPaidSchema = z.object({
  id: z.union([z.string(), z.number()]),
  email: z.string().optional().nullable(),
  contact_email: z.string().optional().nullable(),
  customer: z
    .object({
      id: z.union([z.string(), z.number()]).optional().nullable(),
      email: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  line_items: z
    .array(
      z.object({
        product_id: z.union([z.string(), z.number()]).optional().nullable(),
        handle: z.string().optional().nullable(),
      }),
    )
    .optional(),
});

export type OrderPaid = z.infer<typeof orderPaidSchema>;

export function orderEmail(order: OrderPaid) {
  return (order.customer?.email || order.email || order.contact_email || "")
    .trim()
    .toLowerCase();
}

export function orderProductIds(order: OrderPaid) {
  const ids = new Set<string>();
  for (const item of order.line_items ?? []) {
    if (item.product_id === null || item.product_id === undefined) continue;
    const id = String(item.product_id).trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

/** Catalog handles from a line's product handle, then product id when the handle is missing. */
export function orderPackHandles(order: OrderPaid) {
  const handles = new Set<string>();
  for (const item of order.line_items ?? []) {
    const productId = item.product_id === null || item.product_id === undefined ? null : String(item.product_id).trim();
    const handle = item.handle?.trim() || null;
    if (isExcludedProduct({ handle, productId })) continue;
    const pack = packForLine({ handle, productId });
    if (pack) handles.add(pack.handle);
  }
  return [...handles];
}
