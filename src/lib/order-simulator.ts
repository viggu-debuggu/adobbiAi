import { OrderStatus } from "@prisma/client";
import { prisma } from "./db";
import { DomainError } from "./errors";
import { formatOrderResponse } from "./commerce-service";

const NEXT_STATUS_MAP: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};

const VALID_PATH: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

/**
 * Deterministic order status simulator for testing lifecycle transitions and cancellation restrictions.
 */
export async function simulateOrderProgression(
  userId: string,
  orderIdOrNumber: string,
  targetStatus?: OrderStatus
) {
  const existing = await prisma.order.findFirst({
    where: {
      OR: [{ id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }],
    },
  });

  if (!existing) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }
  if (existing.userId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "Cannot simulate another user's order",
      403
    );
  }
  if (existing.status === "CANCELLED" || existing.status === "DELIVERED") {
    throw new DomainError(
      "TERMINAL_ORDER_STATUS",
      `Order in status '${existing.status}' cannot advance further`,
      409
    );
  }

  const statusesToApply: OrderStatus[] = [];
  if (!targetStatus) {
    const next = NEXT_STATUS_MAP[existing.status];
    if (!next) {
      throw new DomainError(
        "TERMINAL_ORDER_STATUS",
        `Order in status '${existing.status}' has no next transition`,
        409
      );
    }
    statusesToApply.push(next);
  } else {
    const currentIndex = VALID_PATH.indexOf(existing.status);
    const targetIndex = VALID_PATH.indexOf(targetStatus);
    if (targetIndex === -1 || targetIndex <= currentIndex) {
      throw new DomainError(
        "INVALID_STATUS_TRANSITION",
        `Cannot transition order from '${existing.status}' to '${targetStatus}'`,
        409
      );
    }
    for (let i = currentIndex + 1; i <= targetIndex; i++) {
      statusesToApply.push(VALID_PATH[i]);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    for (const nextStatus of statusesToApply) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          status: nextStatus,
          note: `Deterministic simulation transition to ${nextStatus}`,
          changedBy: "simulator",
        },
      });
    }

    const finalStatus = statusesToApply[statusesToApply.length - 1];
    return tx.order.update({
      where: { id: existing.id },
      data: { status: finalStatus },
      include: {
        restaurant: true,
        items: true,
        statusHistory: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
  });

  return formatOrderResponse(updated);
}
