import { NextRequest } from "next/server";
import { AddCartItemRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { addCartItem } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = AddCartItemRequestSchema.parse(body);
    const cart = await addCartItem(
      user,
      parsed,
      parsed.orderDiet
        ? {
            effectiveDiet: parsed.orderDiet,
            confirmJainOverride: parsed.confirmJainOverride,
          }
        : undefined
    );
    return apiSuccess({ cart }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
