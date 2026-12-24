import { z } from "zod";
import { normalizeAllergenList } from "../constants";
import { DietPreferenceSchema } from "./dataset";

const AllergenInputListSchema = z
  .array(z.string().trim().min(1))
  .default([])
  .transform((items) => normalizeAllergenList(items));

export const SignupRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100).optional(),
  fullName: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(80).default("Bengaluru"),
  deliveryAddress: z.string().trim().max(300).default(""),
  diet: DietPreferenceSchema.default("veg"),
  allergens: AllergenInputListSchema,
  budget: z.number().int().positive().max(100000).optional(),
  budgetLimit: z.number().int().positive().max(100000).optional(),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const RegisterRequestSchema = SignupRequestSchema;
export type RegisterRequest = SignupRequest;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  fullName: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  city: z.string().trim().min(1).max(80).optional(),
  defaultCity: z.string().trim().min(1).max(80).optional(),
  deliveryAddress: z.string().trim().max(300).optional(),
  diet: DietPreferenceSchema.optional(),
  allergens: z
    .array(z.string().trim().min(1))
    .transform((items) => normalizeAllergenList(items))
    .optional(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
  budgetLimit: z.number().int().positive().max(100000).nullable().optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).nullable().optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietPreferenceSchema,
  allergens: AllergenInputListSchema,
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional(),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const EvalTokenResponseSchema = z.object({
  token: z.string().min(1),
});
export type EvalTokenResponse = z.infer<typeof EvalTokenResponseSchema>;

export const AddCartItemRequestSchema = z.object({
  dishId: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50),
  mode: z.enum(["increment", "set", "remove"]).optional().default("increment"),
  replaceCart: z.boolean().optional().default(false),
});
export type AddCartItemRequest = z.infer<typeof AddCartItemRequestSchema>;

export const UpdateCartItemRequestSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});
export type UpdateCartItemRequest = z.infer<
  typeof UpdateCartItemRequestSchema
>;

export const PreviewOrderRequestSchema = z.object({
  deliveryAddress: z.string().trim().min(3).max(300).optional(),
});
export type PreviewOrderRequest = z.infer<typeof PreviewOrderRequestSchema>;

export const PlaceOrderRequestSchema = z.object({
  confirmationId: z.string().trim().min(1).optional(),
  confirmation_id: z.string().trim().min(1).optional(),
  deliveryAddress: z.string().trim().min(3).max(300).optional(),
});
export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequestSchema>;

export const CancelOrderRequestSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const ChatRequestSchema = z.object({
  conversationId: z.string().min(1).optional(),
  message: z.string().min(1).max(2000),
  stream: z.boolean().optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
