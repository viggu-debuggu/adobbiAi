import { NextRequest } from "next/server";
import { PlaceOrderRequestSchema } from "@twiggy/shared";
import { requireAuthenticatedUser } from "@/lib/auth";
import { listUserOrders, placeOrderForUser } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const orders = await listUserOrders(user.id);
    return apiSuccess({ orders });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = PlaceOrderRequestSchema.parse(body);
    const order = await placeOrderForUser(
      user,
      parsed.confirmationId ?? parsed.confirmation_id,
      parsed.deliveryAddress
    );
    return apiSuccess({ order }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
