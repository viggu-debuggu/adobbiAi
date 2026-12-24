import { z } from "zod";

export const SearchRestaurantsInputSchema = z
  .object({
    city: z.string().trim().min(1).optional(),
    cuisine: z.string().trim().min(1).optional(),
    vegetarian: z.boolean().optional(),
    max_price: z.number().int().positive().optional(),
    min_rating: z.number().min(0).max(5).optional(),
    max_delivery_eta: z.number().int().positive().optional(),
    spice_level: z.number().int().min(0).max(5).optional(),
    open_only: z.boolean().optional(),
    query: z.string().trim().min(1).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type SearchRestaurantsInput = z.infer<
  typeof SearchRestaurantsInputSchema
>;

export const GetMenuInputSchema = z
  .object({
    restaurant_id: z.string().trim().min(1),
    vegetarian: z.boolean().optional(),
    jain_only: z.boolean().optional(),
    max_price: z.number().int().positive().optional(),
    spice_level: z.number().int().min(0).max(5).optional(),
    respect_profile: z.boolean().optional(),
  })
  .strict();
export type GetMenuInput = z.infer<typeof GetMenuInputSchema>;

export const AddToCartInputSchema = z
  .object({
    dish_id: z.string().trim().min(1),
    quantity: z.number().int().min(1).max(50),
    mode: z.enum(["increment", "set", "remove"]).optional(),
    replace_cart: z.boolean().optional(),
  })
  .strict();
export type AddToCartInput = z.infer<typeof AddToCartInputSchema>;

export const ViewCartInputSchema = z.object({}).strict();
export type ViewCartInput = z.infer<typeof ViewCartInputSchema>;

export const PreviewOrderInputSchema = z.object({}).strict();
export type PreviewOrderInput = z.infer<typeof PreviewOrderInputSchema>;

export const PlaceOrderInputSchema = z
  .object({
    confirmation_id: z.string().trim().min(1),
  })
  .strict();
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;

export const TrackOrderInputSchema = z
  .object({
    order_id: z.string().trim().min(1),
  })
  .strict();
export type TrackOrderInput = z.infer<typeof TrackOrderInputSchema>;

export const CancelOrderInputSchema = z
  .object({
    order_id: z.string().trim().min(1),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type CancelOrderInput = z.infer<typeof CancelOrderInputSchema>;
