import { OrderStatus } from "@prisma/client";
import { prisma } from "./db";
import { DomainError } from "./errors";
import { formatOrderResponse } from "./commerce-service";
import { notifyGroupParticipantsForOrderInTx } from "./notifications";
import { emitOrderStatusEvent } from "./order-events";

const MODERN_PATH: OrderStatus[] = [
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const LEGACY_PATH: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const NEXT_MODERN_MAP: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: "CONFIRMED",
  CONFIRMED: "PREPARING",
  ACCEPTED: "PREPARING",
  PREPARING: "READY_FOR_PICKUP",
  READY_FOR_PICKUP: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};

const ALLOWED_DIRECT_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ["CONFIRMED", "ACCEPTED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
  READY_FOR_PICKUP: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function validateOrderStatusTransition(
  fromStatus: OrderStatus,
  toStatus: OrderStatus
): void {
  const allowed = ALLOWED_DIRECT_TRANSITIONS[fromStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    throw new DomainError(
      "INVALID_STATUS_TRANSITION",
      `Cannot transition order from '${fromStatus}' to '${toStatus}'`,
      409
    );
  }
}

/**
 * Applies a single validated backend lifecycle transition and emits group notifications + SSE update.
 */
export async function transitionOrderStatus(
  userId: string | null,
  orderIdOrNumber: string,
  targetStatus: OrderStatus,
  note?: string,
  options?: { allowAdminOverride?: boolean; changedBy?: string }
) {
  const existing = await prisma.order.findFirst({
    where: {
      OR: [{ id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }],
    },
  });

  if (!existing) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }
  if (!options?.allowAdminOverride && (!userId || existing.userId !== userId)) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot update another user's order status",
      403
    );
  }

  validateOrderStatusTransition(existing.status, targetStatus);

  const actorLabel =
    options?.changedBy ?? (options?.allowAdminOverride ? "admin" : "system");

  const result = await prisma.$transaction(async (tx) => {
    await tx.orderStatusHistory.create({
      data: {
        orderId: existing.id,
        status: targetStatus,
        note: note?.trim() || `Order transitioned to ${targetStatus}`,
        changedBy: actorLabel,
      },
    });

    const updatedOrder = await tx.order.update({
      where: { id: existing.id },
      data: {
        status: targetStatus,
        ...(targetStatus === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      },
      include: {
        restaurant: true,
        address: true,
        items: { include: { dish: { select: { imageUrl: true } } } },
        statusHistory: { orderBy: { createdAt: "asc" } },
      },
    });

    const notifInfo = await notifyGroupParticipantsForOrderInTx(
      tx,
      existing.id,
      targetStatus
    );

    return { updatedOrder, notifInfo };
  });

  emitOrderStatusEvent({
    orderId: result.updatedOrder.id,
    orderNumber: result.updatedOrder.orderNumber,
    status: result.updatedOrder.status,
    groupOrderId: result.notifInfo.groupOrderId,
    participantUserIds: result.notifInfo.recipientUserIds,
    updatedAt: result.updatedOrder.updatedAt.toISOString(),
  });

  return formatOrderResponse(result.updatedOrder);
}

/**
 * Deterministic order status simulator supporting both full modern lifecycle
 * (PLACED -> CONFIRMED -> PREPARING -> READY_FOR_PICKUP -> OUT_FOR_DELIVERY -> DELIVERED)
 * and legacy ACCEPTED transitions while emitting group notifications and SSE updates.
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
    include: { statusHistory: { select: { status: true } } },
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
    const next = NEXT_MODERN_MAP[existing.status];
    if (!next) {
      throw new DomainError(
        "TERMINAL_ORDER_STATUS",
        `Order in status '${existing.status}' has no next transition`,
        409
      );
    }
    statusesToApply.push(next);
  } else {
    const usesModern =
      targetStatus === "CONFIRMED" ||
      targetStatus === "READY_FOR_PICKUP" ||
      existing.statusHistory.some(
        (h) => h.status === "CONFIRMED" || h.status === "READY_FOR_PICKUP"
      );
    const chosenPath = usesModern ? MODERN_PATH : LEGACY_PATH;
    const currentIndex = chosenPath.indexOf(existing.status);
    const targetIndex = chosenPath.indexOf(targetStatus);
    if (currentIndex === -1 || targetIndex === -1 || targetIndex <= currentIndex) {
      throw new DomainError(
        "INVALID_STATUS_TRANSITION",
        `Cannot transition order from '${existing.status}' to '${targetStatus}'`,
        409
      );
    }
    for (let i = currentIndex + 1; i <= targetIndex; i++) {
      statusesToApply.push(chosenPath[i]);
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    let notifInfo: { groupOrderId: string | null; recipientUserIds: string[] } =
      { groupOrderId: null, recipientUserIds: [] };

    for (const nextStatus of statusesToApply) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          status: nextStatus,
          note: `Order status updated to ${nextStatus.replace(/_/g, " ")}`,
          changedBy: "simulator",
        },
      });
      notifInfo = await notifyGroupParticipantsForOrderInTx(
        tx,
        existing.id,
        nextStatus
      );
    }

    const finalStatus = statusesToApply[statusesToApply.length - 1];
    const updatedOrder = await tx.order.update({
      where: { id: existing.id },
      data: { status: finalStatus },
      include: {
        restaurant: true,
        address: true,
        items: { include: { dish: { select: { imageUrl: true } } } },
        statusHistory: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    return { updatedOrder, notifInfo };
  });

  emitOrderStatusEvent({
    orderId: result.updatedOrder.id,
    orderNumber: result.updatedOrder.orderNumber,
    status: result.updatedOrder.status,
    groupOrderId: result.notifInfo.groupOrderId,
    participantUserIds: result.notifInfo.recipientUserIds,
    updatedAt: result.updatedOrder.updatedAt.toISOString(),
  });

  return formatOrderResponse(result.updatedOrder);
}
