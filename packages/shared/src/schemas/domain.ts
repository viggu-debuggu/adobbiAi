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
  orderDiet: DietPreferenceSchema.optional(),
  confirmJainOverride: z.boolean().optional(),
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
  language: z.enum(["hi-IN", "en-IN", "hinglish"]).optional(),
});

export const SmartReorderRequestSchema = z
  .object({
    orderId: z.string().trim().min(1).optional(),
    dishId: z.string().trim().min(1).optional(),
    quantity: z.number().int().min(1).max(20).optional().default(1),
    replaceCart: z.boolean().optional().default(false),
  })
  .refine((v) => Boolean(v.orderId || v.dishId), {
    message: "Either orderId or dishId is required to reorder",
  });

export const CreateGroupOrderRequestSchema = z.object({
  title: z.string().trim().min(1).max(100),
  restaurantId: z.string().trim().min(1).optional(),
  splitMode: z.enum(["ITEM_BASED", "EQUAL"]).optional().default("ITEM_BASED"),
  discountPaise: z.number().int().min(0).max(500000).optional().default(0),
  includeOrganizer: z.boolean().optional().default(true),
  organizerDietPreference: z
    .enum(["veg", "jain", "eggetarian", "nonveg"])
    .optional(),
});

export const AddGroupParticipantRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().optional(),
  dietPreference: z
    .enum(["veg", "jain", "eggetarian", "nonveg"])
    .optional(),
});

export const JoinGroupOrderRequestSchema = z
  .object({
    inviteCode: z.string().trim().min(3).max(64).optional(),
    groupId: z.string().trim().min(1).max(64).optional(),
    dietPreference: z
      .enum(["veg", "jain", "eggetarian", "nonveg"])
      .optional(),
    name: z.string().trim().min(1).max(80).optional(),
  })
  .refine((v) => Boolean(v.inviteCode || v.groupId), {
    message: "Either inviteCode or groupId is required to join a group order",
  });

export const AddGroupItemRequestSchema = z.object({
  participantId: z.string().trim().min(1).optional(),
  dishId: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
});

export const UpdateGroupSplitRequestSchema = z.object({
  splitMode: z.enum(["ITEM_BASED", "EQUAL"]),
  discountPaise: z.number().int().min(0).max(500000).optional(),
  includeOrganizer: z.boolean().optional(),
});

export const UpdateGroupParticipantRequestSchema = z.object({
  isParticipating: z.boolean().optional(),
  isActive: z.boolean().optional(),
  dietPreference: z
    .enum(["veg", "jain", "eggetarian", "nonveg"])
    .optional(),
});

export const UpdateGroupItemRequestSchema = z.object({
  quantity: z.number().int().min(1).max(50),
});

export const GroupDemoPaymentRequestSchema = z.object({
  participantId: z.string().trim().min(1),
  outcome: z.enum(["PAID", "FAILED"]).default("PAID"),
  note: z.string().trim().max(160).optional(),
});

export const DishFeedbackRequestSchema = z.object({
  dishId: z.string().trim().min(1),
  action: z.enum(["LIKE", "DISLIKE", "CLEAR_SENTIMENT", "FAVORITE", "UNFAVORITE"]),
});

export const CreateDishReviewSchema = z.object({
  orderId: z.string().trim().min(1),
  dishId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  reviewText: z.string().trim().max(600).optional(),
});

export const UpdateDishReviewSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  reviewText: z.string().trim().max(600).nullable().optional(),
});

export const CreateRestaurantReviewSchema = z.object({
  orderId: z.string().trim().min(1),
  overallRating: z.number().int().min(1).max(5),
  foodQuality: z.number().int().min(1).max(5),
  packaging: z.number().int().min(1).max(5),
  deliveryExperience: z.number().int().min(1).max(5),
  comment: z.string().trim().max(600).optional(),
});

export const UpdateRestaurantReviewSchema = z.object({
  overallRating: z.number().int().min(1).max(5).optional(),
  foodQuality: z.number().int().min(1).max(5).optional(),
  packaging: z.number().int().min(1).max(5).optional(),
  deliveryExperience: z.number().int().min(1).max(5).optional(),
  comment: z.string().trim().max(600).nullable().optional(),
});

export const MarkNotificationsReadSchema = z.object({
  notificationIds: z.array(z.string().trim().min(1)).optional(),
  markAll: z.boolean().optional().default(false),
});

export const CompareDishesRequestSchema = z
  .object({
    dishIds: z.array(z.string().trim().min(1)).min(1).max(3).optional(),
    queries: z.array(z.string().trim().min(1)).min(1).max(3).optional(),
    maxPrice: z.number().int().positive().max(100000).optional(),
  })
  .refine((v) => (v.dishIds?.length ?? 0) > 0 || (v.queries?.length ?? 0) > 0, {
    message: "Provide 1 to 3 dishIds or dish queries to compare",
  });

export const UpsertNutritionSchema = z.object({
  dishId: z.string().trim().min(1),
  calories: z.number().min(0).max(10000).nullable().optional(),
  caloriesKcal: z.number().min(0).max(10000).nullable().optional(),
  proteinG: z.number().min(0).max(500).nullable().optional(),
  proteinGrams: z.number().min(0).max(500).nullable().optional(),
  carbsG: z.number().min(0).max(1000).nullable().optional(),
  carbohydrateGrams: z.number().min(0).max(1000).nullable().optional(),
  fatG: z.number().min(0).max(500).nullable().optional(),
  fatGrams: z.number().min(0).max(500).nullable().optional(),
  saturatedFatG: z.number().min(0).max(250).nullable().optional(),
  saturatedFatGrams: z.number().min(0).max(250).nullable().optional(),
  fiberG: z.number().min(0).max(200).nullable().optional(),
  fiberGrams: z.number().min(0).max(200).nullable().optional(),
  sugarG: z.number().min(0).max(500).nullable().optional(),
  sugarGrams: z.number().min(0).max(500).nullable().optional(),
  sodiumMg: z.number().min(0).max(20000).nullable().optional(),
  servingSize: z
    .union([z.number().min(0).max(10000), z.string().trim().max(80)])
    .nullable()
    .optional(),
  servingSizeGrams: z.number().min(0).max(10000).nullable().optional(),
  servingUnit: z.string().trim().min(1).max(60).optional().default("g"),
  servingLabel: z.string().trim().max(120).nullable().optional(),
  measurementUnit: z.string().trim().min(1).max(60).optional(),
  ingredients: z.array(z.string().trim().min(1)).optional(),
  isVerified: z.boolean().optional().default(false),
  verificationStatus: z
    .enum(["VERIFIED", "ESTIMATED", "UNAVAILABLE"])
    .optional(),
  source: z.string().trim().max(160).nullable().optional(),
  dataSource: z.string().trim().max(160).nullable().optional(),
  sourceReference: z.string().trim().max(300).nullable().optional(),
  estimationMethod: z.string().trim().max(120).nullable().optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
