import { NextRequest } from "next/server";
import { UpdateCartItemRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { removeCartItem, updateCartItemQuantity } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { itemId } = await context.params;
    const body = await request.json();
    const parsed = UpdateCartItemRequestSchema.parse(body);
    const cart = await updateCartItemQuantity(user, itemId, parsed.quantity);
    return apiSuccess({ cart });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { itemId } = await context.params;
    const cart = await removeCartItem(user, itemId);
    return apiSuccess({ cart });
  } catch (error) {
    return handleRouteError(error);
  }
}
