import { NextRequest } from "next/server";
import { z } from "zod";
import { OrderStatus } from "@prisma/client";
import { ORDER_STATUSES } from "@twiggy/shared";
import { isValidAdminKey, requireAuthenticatedUser } from "@/lib/auth";
import { DomainError, handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { simulateOrderProgression } from "@/lib/order-simulator";

const SimulateRequestSchema = z.object({
  targetStatus: z.enum(ORDER_STATUSES).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser(request);
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ENABLE_ORDER_SIMULATOR !== "true" &&
      !isValidAdminKey(request.headers.get("x-admin-key"))
    ) {
      throw new DomainError(
        "FORBIDDEN",
        "Customer order status simulation is disabled in production",
        403
      );
    }
    const { id } = await context.params;
    const rawBody = await request.text();
    const parsed =
      rawBody.trim().length > 0
        ? SimulateRequestSchema.parse(JSON.parse(rawBody))
        : {};
    const order = await simulateOrderProgression(
      user.id,
      id,
      parsed.targetStatus as OrderStatus | undefined
    );
    return apiSuccess({ order });
  } catch (error) {
    return handleRouteError(error);
  }
}
