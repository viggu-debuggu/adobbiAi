import type { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { DomainError } from "./errors";

export interface GroupStatusNotificationCopy {
  title: string;
  message: string;
}

export function buildGroupOrderNotificationCopy(
  status: OrderStatus,
  groupTitle?: string | null
): GroupStatusNotificationCopy {
  const prefix = groupTitle ? `${groupTitle}: ` : "";
  switch (status) {
    case "PLACED":
      return {
        title: "Group Order Placed",
        message: `${prefix}Your group order has been placed.`,
      };
    case "CONFIRMED":
    case "ACCEPTED":
      return {
        title: "Group Order Confirmed",
        message: `${prefix}Your group order has been confirmed.`,
      };
    case "PREPARING":
      return {
        title: "Preparing Your Food",
        message: `${prefix}Your food is being prepared.`,
      };
    case "READY_FOR_PICKUP":
      return {
        title: "Order Ready",
        message: `${prefix}Your order is ready.`,
      };
    case "OUT_FOR_DELIVERY":
      return {
        title: "Out for Delivery",
        message: `${prefix}Your order is on the way for delivery.`,
      };
    case "DELIVERED":
      return {
        title: "Order Delivered",
        message: `${prefix}Your order has been delivered.`,
      };
    case "CANCELLED":
      return {
        title: "Order Cancelled",
        message: `${prefix}Your group order has been cancelled.`,
      };
  }
}

/**
 * Creates deduplicated notifications for every authorized active participant
 * (and organizer) of a group order linked to `orderId` inside an atomic DB transaction.
 */
export async function notifyGroupParticipantsForOrderInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  status: OrderStatus
): Promise<{ groupOrderId: string | null; recipientUserIds: string[] }> {
  const group = await tx.groupOrder.findFirst({
    where: { finalizedOrderId: orderId },
    include: {
      participants: {
        where: { isActive: true, userId: { not: null } },
        select: { userId: true },
      },
    },
  });

  if (!group) {
    return { groupOrderId: null, recipientUserIds: [] };
  }

  const recipients = new Set<string>([group.organizerId]);
  for (const part of group.participants) {
    if (part.userId) recipients.add(part.userId);
  }

  const copy = buildGroupOrderNotificationCopy(status, group.title);
  const recipientIds = [...recipients];

  await tx.notification.createMany({
    data: recipientIds.map((uid) => ({
      userId: uid,
      groupOrderId: group.id,
      orderId,
      orderStatus: status,
      eventKey: `notif:${orderId}:${status}:${uid}`,
      title: copy.title,
      message: copy.message,
      isRead: false,
    })),
    skipDuplicates: true,
  });

  return { groupOrderId: group.id, recipientUserIds: recipientIds };
}

export async function listUserNotifications(userId: string) {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
  ]);

  return {
    unreadCount,
    notifications: rows.map((n) => ({
      id: n.id,
      groupOrderId: n.groupOrderId,
      orderId: n.orderId,
      orderStatus: n.orderStatus,
      title: n.title,
      message: n.message,
      isRead: n.isRead,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export async function markUserNotificationsRead(
  userId: string,
  input: { notificationIds?: string[]; markAll?: boolean }
) {
  const ids = input.notificationIds?.filter(Boolean) ?? [];

  if (ids.length > 0 && !input.markAll) {
    const existing = await prisma.notification.findMany({
      where: { id: { in: ids } },
      select: { id: true, userId: true },
    });
    if (existing.some((n) => n.userId !== userId)) {
      throw new DomainError(
        "FORBIDDEN",
        "You cannot mark another user's notifications as read",
        403
      );
    }
    await prisma.notification.updateMany({
      where: { userId, id: { in: ids }, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  } else if (input.markAll) {
    await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  return listUserNotifications(userId);
}
