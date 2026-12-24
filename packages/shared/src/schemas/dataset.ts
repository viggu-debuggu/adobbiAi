import { z } from "zod";
import {
  ALLERGEN_CATEGORIES,
  SUPPORTED_DIETS,
  VEG_TYPES,
} from "../constants";

export const AllergenSchema = z.enum(ALLERGEN_CATEGORIES);
export const VegTypeSchema = z.enum(VEG_TYPES);
export const DietPreferenceSchema = z.enum(SUPPORTED_DIETS);

export const RestaurantRecordSchema = z.object({
  id: z.string().regex(/^R\d{3,}$/, "Restaurant ID must match R###"),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});
export type RestaurantRecord = z.infer<typeof RestaurantRecordSchema>;

export const DishRecordSchema = z.object({
  id: z.string().regex(/^D\d{4,}$/, "Dish ID must match D####"),
  restaurant_id: z.string().regex(/^R\d{3,}$/),
  name: z.string().min(1),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(AllergenSchema),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});
export type DishRecord = z.infer<typeof DishRecordSchema>;

export const IntentProfileSchema = z.object({
  diet: DietPreferenceSchema,
  allergens: z.array(AllergenSchema),
  city: z.string().min(1),
  budget: z.number().int().positive().optional(),
});
export type IntentProfile = z.infer<typeof IntentProfileSchema>;

export const IntentRecordSchema = z.object({
  id: z.number().int().positive(),
  profile: IntentProfileSchema,
  text: z.string().min(1),
  expect: z.record(z.unknown()),
});
export type IntentRecord = z.infer<typeof IntentRecordSchema>;
