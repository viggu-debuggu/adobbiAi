import { NextRequest } from "next/server";
import { z } from "zod";
import { getOptionalAuthenticatedUser } from "@/lib/auth";
import { getRestaurantMenu } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

const BooleanQueryParam = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const MenuQuerySchema = z.object({
  vegetarian: BooleanQueryParam.optional(),
  jain_only: BooleanQueryParam.optional(),
  max_price: z.coerce.number().int().positive().optional(),
  spice_level: z.coerce.number().int().min(0).max(5).optional(),
  respect_profile: BooleanQueryParam.optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const parsed = MenuQuerySchema.parse(rawParams);
    const authUser = await getOptionalAuthenticatedUser(request);

    const menu = await getRestaurantMenu(
      id,
      {
        vegetarian: parsed.vegetarian,
        jainOnly: parsed.jain_only,
        maxPrice: parsed.max_price,
        spiceLevel: parsed.spice_level,
        respectProfile: parsed.respect_profile,
      },
      authUser
    );

    return apiSuccess(menu);
  } catch (error) {
    return handleRouteError(error);
  }
}
