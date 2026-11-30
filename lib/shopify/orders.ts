import { z } from "zod";
import { productGid } from "@/lib/shopify/pack-link";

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

/** Product handles sent on the webhook. Pack type is decided from Shopify, not a local list. */
export function orderPackHandles(order: OrderPaid) {
  const handles = new Set<string>();
  for (const item of order.line_items ?? []) {
    const handle = item.handle?.trim();
    if (handle) handles.add(handle);
  }
  return [...handles];
}

export function orderProductGids(order: OrderPaid) {
  return orderProductIds(order).map((id) => productGid(id)).filter(Boolean);
}
