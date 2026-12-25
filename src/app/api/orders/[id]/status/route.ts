import { NextRequest } from "next/server";
import { z } from "zod";
import { OrderStatus } from "@prisma/client";
import { ORDER_STATUSES } from "@twiggy/shared";
import { requireAdminOrMerchantRequest } from "@/lib/auth";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";
import { transitionOrderStatus } from "@/lib/order-simulator";

const TransitionRequestSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(240).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminOrMerchantRequest(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = TransitionRequestSchema.parse(body);
    const order = await transitionOrderStatus(
      null,
      id,
      parsed.status as OrderStatus,
      parsed.note,
      { allowAdminOverride: true, changedBy: "admin" }
    );
    return apiSuccess({ order });
  } catch (error) {
    return handleRouteError(error);
  }
}
