import { NextRequest } from "next/server";
import { z } from "zod";
import { getOptionalAuthenticatedUser } from "@/lib/auth";
import { searchRestaurants } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

const BooleanQueryParam = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const RestaurantQuerySchema = z.object({
  city: z.string().trim().min(1).optional(),
  cuisine: z.string().trim().min(1).optional(),
  vegetarian: BooleanQueryParam.optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_price: z.coerce.number().int().positive().optional(),
  max_delivery_eta: z.coerce.number().int().positive().optional(),
  spice_level: z.coerce.number().int().min(0).max(5).optional(),
  open_only: BooleanQueryParam.optional(),
  q: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(120).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const parsed = RestaurantQuerySchema.parse(rawParams);
    const authUser = await getOptionalAuthenticatedUser(request);

    const restaurants = await searchRestaurants(
      {
        city: parsed.city,
        cuisine: parsed.cuisine,
        vegetarian: parsed.vegetarian,
        minRating: parsed.min_rating,
        maxPrice: parsed.max_price,
        maxDeliveryEta: parsed.max_delivery_eta,
        spiceLevel: parsed.spice_level,
        openOnly: parsed.open_only,
        query: parsed.q,
        limit: parsed.limit,
      },
      authUser
    );

    return apiSuccess({
      count: restaurants.length,
      restaurants,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
