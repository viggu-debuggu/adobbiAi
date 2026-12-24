import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { clearUserCart, getUserCart } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const cart = await getUserCart(user);
    return apiSuccess({ cart });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const cart = await clearUserCart(user);
    return apiSuccess({ cart });
  } catch (error) {
    return handleRouteError(error);
  }
}
