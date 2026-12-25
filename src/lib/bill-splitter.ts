import crypto from "node:crypto";
import { DietPreference, GroupPaymentStatus, Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "./auth";
import { getUserCart } from "./commerce-service";
import { prisma } from "./db";
import { resolveDishImageUrl } from "./dish-images";
import { DomainError } from "./errors";
import {
  formatDishNutrition,
  type FormattedDishNutrition,
} from "./nutrition-service";
import { PRICING_CONSTANTS } from "./pricing";
import { validateDishSafetyForUser } from "./safety";

export type GroupSplitMode = "ITEM_BASED" | "EQUAL";
export type GroupDietPreference = "veg" | "jain" | "eggetarian" | "nonveg";

export interface SplitParticipantInput {
  id: string;
  name: string;
  isOrganizer: boolean;
  isParticipating?: boolean;
  isActive?: boolean;
  userId?: string | null;
  dietPreference?: GroupDietPreference;
  allergens?: string[];
  paymentStatus?: GroupPaymentStatus;
  paidPaise?: number;
  latestPayment?: {
    id: string;
    status: GroupPaymentStatus;
    amountPaise: number;
    provider: string;
    transactionRef: string;
    isDemo: boolean;
    note: string | null;
    createdAt: string;
  } | null;
}

export interface SplitLineItemInput {
  itemId?: string;
  participantId: string;
  dishId: string;
  dishName: string;
  unitPriceInr?: number;
  unitPricePaise?: number;
  quantity: number;
  restaurantId?: string;
  restaurantName?: string;
  vegType?: "veg" | "egg" | "nonveg";
  jainFriendly?: boolean;
  allergens?: string[];
  imageUrl?: string | null;
  nutrition?: FormattedDishNutrition | null;
}

export interface ParticipantSplitBreakdown {
  participantId: string;
  userId: string | null;
  name: string;
  isOrganizer: boolean;
  isParticipating: boolean;
  isActive: boolean;
  dietPreference: GroupDietPreference;
  allergens: string[];
  paymentStatus: GroupPaymentStatus;
  paidPaise: number;
  pendingPaise: number;
  latestPayment: SplitParticipantInput["latestPayment"];
  items: Array<{
    itemId?: string;
    dishId: string;
    dishName: string;
    restaurantId?: string;
    restaurantName?: string;
    vegType?: "veg" | "egg" | "nonveg";
    jainFriendly?: boolean;
    allergens?: string[];
    imageUrl?: string | null;
    nutrition?: FormattedDishNutrition | null;
    unitPriceInr: number;
    unitPricePaise: number;
    quantity: number;
    lineSubtotalPaise: number;
  }>;
  itemSubtotalPaise: number;
  chargedSubtotalPaise: number;
  taxSharePaise: number;
  deliverySharePaise: number;
  discountSharePaise: number;
  payablePaise: number;
  payableInrFormatted: string;
}

export interface GroupBillSplitResult {
  splitMode: GroupSplitMode;
  paymentCollected: false;
  allocationExplanation: string;
  activeParticipantCount: number;
  totalParticipantCount: number;
  subtotalPaise: number;
  taxesPaise: number;
  deliveryFeePaise: number;
  discountPaise: number;
  finalTotalPaise: number;
  reconciledSumPaise: number;
  reconcilesExact: boolean;
  validationMessage: string | null;
  participants: ParticipantSplitBreakdown[];
}

export function formatPaiseToInr(paise: number): string {
  const whole = (paise / 100).toFixed(2);
  return whole.endsWith(".00") ? `₹${paise / 100}` : `₹${whole}`;
}

/**
 * Deterministic Hamilton largest-remainder allocator operating strictly on integer paise
 * so sum(allocated) === totalPaise without JS floating-point drift.
 */
export function allocateProportionalPaise(
  totalPaise: number,
  weights: number[]
): number[] {
  if (weights.length === 0) return [];
  if (totalPaise <= 0) return weights.map(() => 0);

  const safeWeights = weights.map((w) => Math.max(0, Math.round(w)));
  const sumWeights = safeWeights.reduce((acc, w) => acc + w, 0);
  if (sumWeights <= 0) {
    return weights.map(() => 0);
  }

  const shares = safeWeights.map((w, index) => {
    const numerator = totalPaise * w;
    const base = Math.floor(numerator / sumWeights);
    const remainder = numerator % sumWeights;
    return { index, base, remainder };
  });

  const allocated = shares.map((s) => s.base);
  const remaining = totalPaise - allocated.reduce((a, b) => a + b, 0);

  const byRemainder = [...shares].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index
  );
  for (let i = 0; i < remaining; i++) {
    allocated[byRemainder[i].index] += 1;
  }

  return allocated;
}

/**
 * Computes tax & delivery fees strictly in integer paise from subtotalPaise,
 * matching backend cart pricing (5% GST + ₹40 delivery below ₹500).
 */
export function computeTotalsPaise(
  subtotalPaise: number,
  options?: {
    taxPaiseOverride?: number;
    deliveryFeePaiseOverride?: number;
    discountPaise?: number;
  }
) {
  if (subtotalPaise <= 0) {
    return {
      subtotalPaise: 0,
      taxesPaise: 0,
      deliveryFeePaise: 0,
      preDiscountTotalPaise: 0,
      discountPaise: 0,
      finalTotalPaise: 0,
    };
  }

  // Match backend calculateCartTotal integer-rupee GST rounding when subtotal is whole rupees,
  // preserving exact paisa precision when subtotals include fractional paise.
  const taxesPaise =
    options?.taxPaiseOverride !== undefined
      ? Math.max(0, Math.round(options.taxPaiseOverride))
      : subtotalPaise % 100 === 0
        ? Math.round((subtotalPaise / 100) * PRICING_CONSTANTS.gstRate) * 100
        : Math.round(subtotalPaise * PRICING_CONSTANTS.gstRate);

  const thresholdPaise = PRICING_CONSTANTS.freeDeliveryThreshold * 100;
  const deliveryFeePaise =
    options?.deliveryFeePaiseOverride !== undefined
      ? Math.max(0, Math.round(options.deliveryFeePaiseOverride))
      : subtotalPaise >= thresholdPaise
        ? 0
        : PRICING_CONSTANTS.standardDeliveryFee * 100;

  const preDiscountTotalPaise = subtotalPaise + taxesPaise + deliveryFeePaise;
  const requestedDiscount = Math.max(0, Math.round(options?.discountPaise ?? 0));
  const discountPaise = Math.min(requestedDiscount, preDiscountTotalPaise);
  const finalTotalPaise = preDiscountTotalPaise - discountPaise;

  return {
    subtotalPaise,
    taxesPaise,
    deliveryFeePaise,
    preDiscountTotalPaise,
    discountPaise,
    finalTotalPaise,
  };
}

/**
 * Computes exact, reconciled group bill splits using pure integer paise arithmetic.
 * Excludes inactive/removed participants and non-participating organizers cleanly.
 */
export function calculateGroupBillSplit(params: {
  participants: SplitParticipantInput[];
  items: SplitLineItemInput[];
  splitMode: GroupSplitMode;
  discountPaise?: number;
  taxPaiseOverride?: number;
  deliveryFeePaiseOverride?: number;
}): GroupBillSplitResult {
  const { participants, items, splitMode } = params;

  const visibleParticipants = participants.filter((p) => p.isActive !== false);
  const participatingFlags = visibleParticipants.map(
    (p) => p.isParticipating !== false
  );
  const activeParticipantIds = new Set(
    visibleParticipants
      .filter((p) => p.isParticipating !== false)
      .map((p) => p.id)
  );
  const visibleParticipantIds = new Set(visibleParticipants.map((p) => p.id));

  const participantItemsMap = new Map<
    string,
    ParticipantSplitBreakdown["items"]
  >();
  for (const p of visibleParticipants) {
    participantItemsMap.set(p.id, []);
  }

  let rawSubtotalPaise = 0;
  for (const item of items) {
    if (!visibleParticipantIds.has(item.participantId)) {
      continue;
    }
    const unitPricePaise =
      item.unitPricePaise !== undefined
        ? Math.max(0, Math.round(item.unitPricePaise))
        : Math.max(0, Math.round((item.unitPriceInr ?? 0) * 100));
    const quantity = Math.max(0, Math.round(item.quantity));
    const lineSubtotalPaise = unitPricePaise * quantity;
    rawSubtotalPaise += lineSubtotalPaise;

    const list = participantItemsMap.get(item.participantId);
    if (list) {
      list.push({
        itemId: item.itemId,
        dishId: item.dishId,
        dishName: item.dishName,
        ...(item.restaurantId ? { restaurantId: item.restaurantId } : {}),
        ...(item.restaurantName ? { restaurantName: item.restaurantName } : {}),
        ...(item.vegType ? { vegType: item.vegType } : {}),
        ...(item.jainFriendly !== undefined
          ? { jainFriendly: item.jainFriendly }
          : {}),
        ...(item.allergens ? { allergens: item.allergens } : {}),
        ...(item.imageUrl !== undefined ? { imageUrl: item.imageUrl } : {}),
        ...(item.nutrition !== undefined ? { nutrition: item.nutrition } : {}),
        unitPriceInr: unitPricePaise / 100,
        unitPricePaise,
        quantity,
        lineSubtotalPaise,
      });
    }
  }

  const rawItemSubtotalsPaise = visibleParticipants.map((p) =>
    (participantItemsMap.get(p.id) ?? []).reduce(
      (sum, i) => sum + i.lineSubtotalPaise,
      0
    )
  );

  const totals = computeTotalsPaise(rawSubtotalPaise, {
    discountPaise: params.discountPaise,
    taxPaiseOverride: params.taxPaiseOverride,
    deliveryFeePaiseOverride: params.deliveryFeePaiseOverride,
  });

  const activeParticipantCount = participatingFlags.filter(Boolean).length;
  const hasOrderItems = totals.subtotalPaise > 0 && activeParticipantCount > 0;

  let weights: number[];
  if (!hasOrderItems) {
    weights = visibleParticipants.map(() => 0);
  } else if (splitMode === "EQUAL") {
    weights = participatingFlags.map((isPart) => (isPart ? 1 : 0));
  } else {
    weights = rawItemSubtotalsPaise.map((sub, idx) =>
      participatingFlags[idx] ? sub : 0
    );
    if (weights.every((w) => w === 0)) {
      weights = rawItemSubtotalsPaise;
    }
  }

  const chargedSubtotalShares =
    splitMode === "EQUAL"
      ? allocateProportionalPaise(totals.subtotalPaise, weights)
      : rawItemSubtotalsPaise;
  const taxShares = allocateProportionalPaise(totals.taxesPaise, weights);
  const deliveryShares = allocateProportionalPaise(
    totals.deliveryFeePaise,
    weights
  );

  const preDiscountShares = visibleParticipants.map(
    (_p, idx) =>
      chargedSubtotalShares[idx] + taxShares[idx] + deliveryShares[idx]
  );
  const discountShares = allocateProportionalPaise(
    totals.discountPaise,
    preDiscountShares
  );

  const participantSplits: ParticipantSplitBreakdown[] =
    visibleParticipants.map((p, idx) => {
      const payablePaise = Math.max(
        0,
        preDiscountShares[idx] - discountShares[idx]
      );
      const paidPaise = Math.max(0, p.paidPaise ?? 0);
      const pendingPaise = Math.max(0, payablePaise - paidPaise);
      const effectivePaymentStatus: GroupPaymentStatus =
        payablePaise > 0 && paidPaise >= payablePaise
          ? "PAID"
          : p.paymentStatus === "PAID" && payablePaise > paidPaise
            ? "PENDING"
            : p.paymentStatus ?? "PENDING";

      return {
        participantId: p.id,
        userId: p.userId ?? null,
        name: p.name,
        isOrganizer: p.isOrganizer,
        isParticipating: p.isParticipating !== false,
        isActive: p.isActive !== false,
        dietPreference: p.dietPreference ?? "veg",
        allergens: p.allergens ?? [],
        paymentStatus: effectivePaymentStatus,
        paidPaise,
        pendingPaise,
        latestPayment: p.latestPayment ?? null,
        items: participantItemsMap.get(p.id) ?? [],
        itemSubtotalPaise: rawItemSubtotalsPaise[idx],
        chargedSubtotalPaise: chargedSubtotalShares[idx],
        taxSharePaise: taxShares[idx],
        deliverySharePaise: deliveryShares[idx],
        discountSharePaise: discountShares[idx],
        payablePaise,
        payableInrFormatted: formatPaiseToInr(payablePaise),
      };
    });

  const reconciledSumPaise = participantSplits.reduce(
    (sum, p) => sum + p.payablePaise,
    0
  );

  const reconcilesExact =
    reconciledSumPaise === totals.finalTotalPaise &&
    (totals.finalTotalPaise === 0 || activeParticipantIds.size > 0);

  let validationMessage: string | null = null;
  if (!reconcilesExact) {
    validationMessage =
      activeParticipantIds.size === 0 && totals.finalTotalPaise > 0
        ? "Cannot split bill: no active participating members are selected."
        : `Split mismatch: sum of participant shares (${formatPaiseToInr(reconciledSumPaise)}) does not match final order total (${formatPaiseToInr(totals.finalTotalPaise)}).`;
  }

  const allocationExplanation =
    splitMode === "EQUAL"
      ? `Equal split across ${activeParticipantCount} active participant(s): subtotal, 5% GST, delivery charges, and discounts are split equally with integer-paise largest-remainder reconciliation.`
      : "Item-based split: each participant pays for their own selected dishes plus proportional 5% GST, delivery fee, and discount allocation using integer-paise largest-remainder rounding.";

  return {
    splitMode,
    paymentCollected: false,
    allocationExplanation,
    activeParticipantCount,
    totalParticipantCount: visibleParticipants.length,
    subtotalPaise: totals.subtotalPaise,
    taxesPaise: totals.taxesPaise,
    deliveryFeePaise: totals.deliveryFeePaise,
    discountPaise: totals.discountPaise,
    finalTotalPaise: totals.finalTotalPaise,
    reconciledSumPaise,
    reconcilesExact,
    validationMessage,
    participants: participantSplits,
  };
}

const GROUP_DETAIL_INCLUDE = {
  restaurant: true,
  participants: {
    where: { isActive: true },
    include: {
      user: { include: { preferences: true } },
      payments: { orderBy: { createdAt: "desc" as const } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  items: {
    include: {
      dish: {
        include: { restaurant: true, nutrition: true },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

function generateGroupInviteCode(): string {
  return `GRP-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function resolveParticipantSafetyProfile(participant: {
  dietPreference: DietPreference | null;
  user?: {
    preferences?: { diet: DietPreference; allergens: string[] } | null;
  } | null;
}): { diet: DietPreference; allergens: string[] } {
  const diet =
    participant.dietPreference ??
    participant.user?.preferences?.diet ??
    "veg";
  const allergens = participant.user?.preferences?.allergens ?? [];
  return { diet, allergens };
}

async function reconcileGroupPaymentsInTx(
  tx: Prisma.TransactionClient,
  groupId: string
) {
  const fresh = await tx.groupOrder.findUnique({
    where: { id: groupId },
    include: {
      participants: {
        where: { isActive: true },
        include: { payments: { where: { status: "PAID" } } },
        orderBy: { createdAt: "asc" },
      },
      items: { include: { dish: true } },
    },
  });
  if (!fresh) return;

  const split = calculateGroupBillSplit({
    participants: fresh.participants.map((p) => ({
      id: p.id,
      name: p.name,
      userId: p.userId,
      isOrganizer: p.isOrganizer,
      isParticipating: p.isParticipating,
      isActive: p.isActive,
    })),
    items: fresh.items.map((i) => ({
      itemId: i.id,
      participantId: i.participantId,
      dishId: i.dishId,
      dishName: i.dish.name,
      unitPricePaise: i.dish.price * 100,
      quantity: i.quantity,
    })),
    splitMode: fresh.splitMode,
    discountPaise: fresh.discountPaise,
  });

  for (const part of fresh.participants) {
    const share = split.participants.find((s) => s.participantId === part.id);
    const payable = share?.payablePaise ?? 0;
    const paidSum = part.payments.reduce((acc, row) => acc + row.amountPaise, 0);
    if (part.paymentStatus === "PAID" && payable > paidSum) {
      await tx.groupParticipant.update({
        where: { id: part.id },
        data: { paymentStatus: "PENDING" },
      });
    } else if (payable === 0 && part.paymentStatus !== "PENDING") {
      await tx.groupParticipant.update({
        where: { id: part.id },
        data: { paymentStatus: "PENDING" },
      });
    }
  }
}

export async function loadAuthorizedGroup(
  groupId: string,
  userId: string,
  options: { organizerOnly?: boolean } = {}
) {
  const group = await prisma.groupOrder.findUnique({
    where: { id: groupId },
    include: GROUP_DETAIL_INCLUDE,
  });

  if (!group) {
    throw new DomainError("GROUP_NOT_FOUND", "Group order not found", 404);
  }

  const isMember =
    group.organizerId === userId ||
    group.participants.some((p) => p.isActive && p.userId === userId);
  if (!isMember) {
    throw new DomainError(
      "FORBIDDEN",
      "Only active participants of this group order can view or access its bill",
      403
    );
  }

  if (options.organizerOnly && group.organizerId !== userId) {
    throw new DomainError(
      "FORBIDDEN",
      "Only the group organizer can modify or finalize this group order",
      403
    );
  }

  return group;
}

export function formatGroupOrderDetail(
  group: Awaited<ReturnType<typeof loadAuthorizedGroup>>,
  viewerUserId?: string
) {
  const split = calculateGroupBillSplit({
    participants: group.participants.map((p) => {
      const paidPaise = (p.payments ?? [])
        .filter((pay) => pay.status === "PAID")
        .reduce((acc, pay) => acc + pay.amountPaise, 0);
      const latest = p.payments?.[0] ?? null;
      return {
        id: p.id,
        name: p.name,
        userId: p.userId,
        isOrganizer: p.isOrganizer,
        isParticipating: p.isParticipating,
        isActive: p.isActive,
        dietPreference:
          (p.dietPreference ??
            p.user?.preferences?.diet ??
            "veg") as GroupDietPreference,
        allergens: p.user?.preferences?.allergens ?? [],
        paymentStatus: p.paymentStatus ?? "PENDING",
        paidPaise,
        latestPayment: latest
          ? {
              id: latest.id,
              status: latest.status,
              amountPaise: latest.amountPaise,
              provider: latest.provider,
              transactionRef: latest.transactionRef,
              isDemo: latest.isDemo,
              note: latest.note,
              createdAt: latest.createdAt.toISOString(),
            }
          : null,
      };
    }),
    items: group.items.map((i) => ({
      itemId: i.id,
      participantId: i.participantId,
      dishId: i.dishId,
      dishName: i.dish.name,
      restaurantId: i.dish.restaurantId,
      restaurantName: i.dish.restaurant?.name,
      vegType: i.dish.vegType,
      jainFriendly: i.dish.jainFriendly,
      allergens: i.dish.allergens,
      imageUrl: resolveDishImageUrl(i.dish.name, i.dish.imageUrl),
      nutrition: formatDishNutrition(i.dish.nutrition),
      unitPricePaise: i.dish.price * 100,
      quantity: i.quantity,
    })),
    splitMode: group.splitMode,
    discountPaise: group.discountPaise,
  });

  const myParticipant = viewerUserId
    ? split.participants.find((p) => p.userId === viewerUserId) ?? null
    : null;

  const totalPaidPaise = Math.min(
    split.finalTotalPaise,
    split.participants.reduce((sum, p) => sum + p.paidPaise, 0)
  );
  const totalPendingPaise = Math.max(0, split.finalTotalPaise - totalPaidPaise);
  const failedCount = split.participants.filter(
    (p) => p.paymentStatus === "FAILED"
  ).length;

  return {
    id: group.id,
    inviteCode: group.inviteCode,
    invitePath: `/?group=${encodeURIComponent(group.id)}&invite=${encodeURIComponent(group.inviteCode)}`,
    title: group.title,
    organizerId: group.organizerId,
    isOrganizer: viewerUserId ? group.organizerId === viewerUserId : undefined,
    myParticipantId: myParticipant?.participantId ?? null,
    allowCrossDiet: group.allowCrossDiet,
    status: group.status,
    splitMode: group.splitMode,
    discountPaise: group.discountPaise,
    finalizedOrderId: group.finalizedOrderId,
    finalizedOrder: null as {
      id: string;
      orderNumber: string;
      status: string;
      etaMinutes: number;
      updatedAt: string;
      statusHistory: Array<{
        id: string;
        status: string;
        note: string | null;
        createdAt: string;
      }>;
    } | null,
    restaurant: group.restaurant
      ? {
          id: group.restaurant.id,
          name: group.restaurant.name,
          city: group.restaurant.city,
          cuisine: group.restaurant.cuisine,
          isOpen: group.restaurant.isOpen,
        }
      : null,
    paymentSummary: {
      totalOrderPaise: split.finalTotalPaise,
      totalPaidPaise,
      totalPendingPaise,
      failedParticipantCount: failedCount,
      allPaid: split.finalTotalPaise > 0 && totalPendingPaise === 0,
      demoOnly: true,
    },
    createdAt: group.createdAt.toISOString(),
    split,
  };
}

async function attachFinalizedOrderSummaries<
  T extends { finalizedOrderId: string | null; finalizedOrder: unknown },
>(formatted: T[]): Promise<T[]> {
  const orderIds = formatted
    .map((g) => g.finalizedOrderId)
    .filter((id): id is string => Boolean(id));
  if (orderIds.length === 0) return formatted;

  const orders = await prisma.order.findMany({
    where: { id: { in: orderIds } },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      etaMinutes: true,
      updatedAt: true,
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: { id: true, status: true, note: true, createdAt: true },
      },
    },
  });
  const byId = new Map(
    orders.map((o) => [
      o.id,
      {
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        etaMinutes: o.etaMinutes,
        updatedAt: o.updatedAt.toISOString(),
        statusHistory: o.statusHistory.map((h) => ({
          id: h.id,
          status: h.status,
          note: h.note,
          createdAt: h.createdAt.toISOString(),
        })),
      },
    ])
  );

  return formatted.map((g) => ({
    ...g,
    finalizedOrder: g.finalizedOrderId ? byId.get(g.finalizedOrderId) ?? null : null,
  }));
}

export async function listUserGroupOrders(userId: string) {
  const groups = await prisma.groupOrder.findMany({
    where: {
      OR: [
        { organizerId: userId },
        { participants: { some: { userId, isActive: true } } },
      ],
    },
    include: GROUP_DETAIL_INCLUDE,
    orderBy: { updatedAt: "desc" },
  });

  return attachFinalizedOrderSummaries(
    groups.map((g) => formatGroupOrderDetail(g, userId))
  );
}

export async function createGroupOrder(
  user: AuthenticatedUser,
  input: {
    title: string;
    restaurantId?: string;
    splitMode?: GroupSplitMode;
    discountPaise?: number;
    includeOrganizer?: boolean;
    organizerDietPreference?: GroupDietPreference;
  }
) {
  if (input.restaurantId) {
    const rest = await prisma.restaurant.findUnique({
      where: { id: input.restaurantId },
    });
    if (!rest) {
      throw new DomainError(
        "RESTAURANT_NOT_FOUND",
        `Restaurant '${input.restaurantId}' not found`,
        404
      );
    }
  }

  const organizerDiet =
    input.organizerDietPreference ??
    ((user.preferences?.diet ?? "veg") as GroupDietPreference);

  const created = await prisma.groupOrder.create({
    data: {
      inviteCode: generateGroupInviteCode(),
      title: input.title.trim(),
      organizerId: user.id,
      restaurantId: input.restaurantId ?? null,
      splitMode: input.splitMode ?? "ITEM_BASED",
      discountPaise: input.discountPaise ?? 0,
      allowCrossDiet: true,
      participants: {
        create: {
          userId: user.id,
          name: user.profile?.fullName?.trim() || "Organizer",
          isOrganizer: true,
          isParticipating: input.includeOrganizer !== false,
          isActive: true,
          dietPreference: organizerDiet,
        },
      },
    },
    include: GROUP_DETAIL_INCLUDE,
  });

  return formatGroupOrderDetail(created, user.id);
}

export async function previewGroupInviteForUser(
  inviteCode?: string,
  groupId?: string
) {
  const code = inviteCode?.trim().toUpperCase();
  const group = await prisma.groupOrder.findFirst({
    where: code ? { inviteCode: code } : { id: groupId?.trim() },
    include: {
      organizer: { include: { profile: true } },
      restaurant: true,
      participants: { where: { isActive: true } },
    },
  });

  if (!group) {
    throw new DomainError(
      "GROUP_INVITE_NOT_FOUND",
      "Invalid or expired group invitation link",
      404
    );
  }

  return {
    id: group.id,
    inviteCode: group.inviteCode,
    title: group.title,
    status: group.status,
    splitMode: group.splitMode,
    organizerName: group.organizer.profile?.fullName || "Group Organizer",
    participantCount: group.participants.length,
    restaurant: group.restaurant
      ? {
          id: group.restaurant.id,
          name: group.restaurant.name,
          city: group.restaurant.city,
        }
      : null,
  };
}

export async function joinGroupOrder(
  user: AuthenticatedUser,
  input: {
    inviteCode?: string;
    groupId?: string;
    dietPreference?: GroupDietPreference;
    name?: string;
  }
) {
  const normalizedCode = input.inviteCode?.trim().toUpperCase();
  const group = await prisma.groupOrder.findFirst({
    where: normalizedCode
      ? { inviteCode: normalizedCode }
      : { id: input.groupId?.trim() },
    include: GROUP_DETAIL_INCLUDE,
  });

  if (!group) {
    throw new DomainError(
      "GROUP_INVITE_NOT_FOUND",
      "Group order invitation not found",
      404
    );
  }

  const existingActive = group.participants.find(
    (p) => p.userId === user.id && p.isActive
  );
  if (group.status !== "OPEN" && !existingActive) {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot join a group order that has already been finalized or cancelled",
      409
    );
  }

  const desiredName =
    input.name?.trim() ||
    user.profile?.fullName?.trim() ||
    user.email.split("@")[0] ||
    "Friend";

  await prisma.$transaction(async (tx) => {
    const existingAny = await tx.groupParticipant.findUnique({
      where: {
        groupOrderId_userId: {
          groupOrderId: group.id,
          userId: user.id,
        },
      },
    });

    if (existingAny) {
      if (existingAny.isActive && input.dietPreference) {
        const ownedItems = await tx.groupOrderItem.findMany({
          where: { groupOrderId: group.id, participantId: existingAny.id },
          include: { dish: { include: { restaurant: true } } },
        });
        for (const item of ownedItems) {
          const check = validateDishSafetyForUser(
            item.dish,
            item.dish.restaurant,
            {
              diet: input.dietPreference as DietPreference,
              allergens: user.preferences?.allergens ?? [],
            }
          );
          if (!check.valid && check.code !== "RESTAURANT_CLOSED") {
            throw new DomainError(
              "DIET_SWITCH_ITEM_CONFLICT",
              `Remove "${item.dish.name}" from your group items before switching to ${input.dietPreference}`,
              409
            );
          }
        }
      }

      await tx.groupParticipant.update({
        where: { id: existingAny.id },
        data: {
          isActive: true,
          isParticipating: true,
          ...(input.dietPreference
            ? { dietPreference: input.dietPreference }
            : !existingAny.dietPreference
              ? {
                  dietPreference:
                    (user.preferences?.diet ?? "veg") as DietPreference,
                }
              : {}),
        },
      });
      return;
    }

    const dupName = await tx.groupParticipant.findFirst({
      where: {
        groupOrderId: group.id,
        isActive: true,
        name: { equals: desiredName, mode: "insensitive" },
      },
    });

    const resolvedName = dupName
      ? `${desiredName} (${user.email.slice(0, 4)})`
      : desiredName;

    await tx.groupParticipant.create({
      data: {
        groupOrderId: group.id,
        userId: user.id,
        name: resolvedName,
        isOrganizer: false,
        isParticipating: true,
        isActive: true,
        dietPreference:
          (input.dietPreference ??
            user.preferences?.diet ??
            "veg") as DietPreference,
      },
    });
  });

  return getGroupOrderForMember(group.id, user.id);
}

export async function getGroupOrderForMember(groupId: string, userId: string) {
  const group = await loadAuthorizedGroup(groupId, userId);
  const [enriched] = await attachFinalizedOrderSummaries([
    formatGroupOrderDetail(group, userId),
  ]);
  return enriched;
}

export async function addGroupParticipant(
  groupId: string,
  userId: string,
  input: {
    name: string;
    email?: string;
    dietPreference?: GroupDietPreference;
  }
) {
  const group = await loadAuthorizedGroup(groupId, userId, {
    organizerOnly: true,
  });
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot add participants after the group order is finalized",
      409
    );
  }

  const trimmedName = input.name.trim();
  const linkedUser = input.email
    ? await prisma.user.findUnique({
        where: { email: input.email.trim().toLowerCase() },
        include: { preferences: true },
      })
    : null;

  await prisma.$transaction(async (tx) => {
    if (linkedUser) {
      const existingByUser = await tx.groupParticipant.findUnique({
        where: {
          groupOrderId_userId: {
            groupOrderId: group.id,
            userId: linkedUser.id,
          },
        },
      });
      if (existingByUser) {
        if (existingByUser.isActive) {
          throw new DomainError(
            "DUPLICATE_PARTICIPANT",
            "User is already a participant in this group order",
            409
          );
        }
        await tx.groupParticipant.update({
          where: { id: existingByUser.id },
          data: {
            name: trimmedName,
            isActive: true,
            isParticipating: true,
            dietPreference:
              (input.dietPreference ??
                linkedUser.preferences?.diet ??
                "veg") as DietPreference,
          },
        });
        return;
      }
    }

    const dupName = await tx.groupParticipant.findFirst({
      where: {
        groupOrderId: group.id,
        isActive: true,
        name: { equals: trimmedName, mode: "insensitive" },
      },
    });
    if (dupName) {
      throw new DomainError(
        "DUPLICATE_PARTICIPANT",
        `Participant '${trimmedName}' already exists in this group order`,
        409
      );
    }

    await tx.groupParticipant.create({
      data: {
        groupOrderId: group.id,
        name: trimmedName,
        userId: linkedUser?.id ?? null,
        isOrganizer: false,
        isParticipating: true,
        isActive: true,
        dietPreference:
          (input.dietPreference ??
            linkedUser?.preferences?.diet ??
            "veg") as DietPreference,
      },
    });
  });

  return getGroupOrderForMember(group.id, userId);
}

export async function updateGroupParticipant(
  groupId: string,
  userId: string,
  participantId: string,
  input: {
    isParticipating?: boolean;
    isActive?: boolean;
    dietPreference?: GroupDietPreference;
  }
) {
  const group = await loadAuthorizedGroup(groupId, userId);
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot modify participants after the group order is finalized",
      409
    );
  }

  const participant = group.participants.find(
    (p) => p.id === participantId && p.isActive
  );
  if (!participant) {
    throw new DomainError(
      "PARTICIPANT_NOT_FOUND",
      "Group participant not found",
      404
    );
  }

  const isOrganizer = group.organizerId === userId;
  const isSelf = participant.userId === userId;
  if (!isOrganizer && !isSelf) {
    throw new DomainError(
      "FORBIDDEN",
      "Only the organizer or the participant themselves can update this profile",
      403
    );
  }

  if (input.isActive === false) {
    if (!isOrganizer) {
      throw new DomainError(
        "FORBIDDEN",
        "Only the group organizer can remove other participants",
        403
      );
    }
    return removeGroupParticipant(groupId, userId, participantId);
  }

  if (!isOrganizer && input.isParticipating !== undefined) {
    throw new DomainError(
      "FORBIDDEN",
      "Only the group organizer can change bill split participation status",
      403
    );
  }

  if (input.isParticipating === false) {
    const ownedItemCount = await prisma.groupOrderItem.count({
      where: { groupOrderId: group.id, participantId: participant.id },
    });
    if (ownedItemCount > 0) {
      throw new DomainError(
        "PARTICIPANT_HAS_ITEMS",
        "Remove or reassign this participant's items before excluding them from the bill split",
        409
      );
    }
  }

  if (input.dietPreference) {
    const ownedItems = group.items.filter(
      (i) => i.participantId === participant.id
    );
    const participantAllergens =
      participant.user?.preferences?.allergens ?? [];
    for (const item of ownedItems) {
      const check = validateDishSafetyForUser(
        item.dish,
        item.dish.restaurant,
        {
          diet: input.dietPreference as DietPreference,
          allergens: participantAllergens,
        }
      );
      if (!check.valid && check.code !== "RESTAURANT_CLOSED") {
        throw new DomainError(
          "DIET_SWITCH_ITEM_CONFLICT",
          `Remove "${item.dish.name}" from items before switching dietary preference to ${input.dietPreference}`,
          409
        );
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.groupParticipant.update({
      where: { id: participant.id },
      data: {
        ...(input.isParticipating !== undefined
          ? { isParticipating: input.isParticipating }
          : {}),
        ...(input.dietPreference !== undefined
          ? { dietPreference: input.dietPreference }
          : {}),
      },
    });
    if (input.isParticipating !== undefined) {
      await reconcileGroupPaymentsInTx(tx, group.id);
    }
  });

  return getGroupOrderForMember(group.id, userId);
}

export async function removeGroupParticipant(
  groupId: string,
  userId: string,
  participantId: string
) {
  const group = await loadAuthorizedGroup(groupId, userId, {
    organizerOnly: true,
  });
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot remove participants after the group order is finalized",
      409
    );
  }

  const participant = await prisma.groupParticipant.findFirst({
    where: { id: participantId, groupOrderId: group.id, isActive: true },
  });
  if (!participant) {
    throw new DomainError(
      "PARTICIPANT_NOT_FOUND",
      "Group participant not found",
      404
    );
  }
  if (participant.isOrganizer) {
    throw new DomainError(
      "ORGANIZER_CANNOT_BE_REMOVED",
      "Organizer membership cannot be deleted; mark organizer as not participating instead.",
      409
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.groupOrderItem.deleteMany({
      where: { groupOrderId: group.id, participantId: participant.id },
    });
    await tx.groupParticipant.update({
      where: { id: participant.id },
      data: { isActive: false, isParticipating: false },
    });
    const remainingItems = await tx.groupOrderItem.count({
      where: { groupOrderId: group.id },
    });
    if (remainingItems === 0) {
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { restaurantId: null },
      });
    }
    await reconcileGroupPaymentsInTx(tx, group.id);
  });

  return getGroupOrderForMember(group.id, userId);
}

export async function addGroupOrderItem(
  groupId: string,
  user: AuthenticatedUser,
  input: { participantId?: string; dishId: string; quantity: number }
) {
  const group = await loadAuthorizedGroup(groupId, user.id);
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot add items after the group order is finalized",
      409
    );
  }

  const participant = input.participantId
    ? group.participants.find(
        (p) => p.id === input.participantId && p.isActive
      )
    : group.participants.find((p) => p.userId === user.id && p.isActive);

  if (!participant) {
    throw new DomainError(
      "PARTICIPANT_NOT_FOUND",
      "Active group participant not found",
      404
    );
  }
  if (!participant.isParticipating) {
    throw new DomainError(
      "PARTICIPANT_EXCLUDED",
      "Cannot assign dishes to a participant who opted out of the group order",
      409
    );
  }

  if (group.organizerId !== user.id && participant.userId !== user.id) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot assign items to another group participant",
      403
    );
  }

  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' not found`,
      404
    );
  }

  if (group.restaurantId && group.restaurantId !== dish.restaurantId) {
    throw new DomainError(
      "GROUP_RESTAURANT_MISMATCH",
      `Group order is locked to restaurant ${group.restaurantId}`,
      409
    );
  }

  // Validate STRICTLY against the selecting participant's order diet & permanent allergens.
  const safetyProfile = resolveParticipantSafetyProfile(participant);
  const checkRes = validateDishSafetyForUser(dish, dish.restaurant, {
    diet: safetyProfile.diet,
    allergens: safetyProfile.allergens,
  });
  if (!checkRes.valid) {
    throw new DomainError(
      checkRes.code ?? "SAFETY_VIOLATION",
      checkRes.reason ?? "Dish violates participant dietary or allergen restrictions",
      checkRes.code === "RESTAURANT_CLOSED" ? 409 : 422
    );
  }

  await prisma.$transaction(async (tx) => {
    const freshGroup = await tx.groupOrder.findUniqueOrThrow({
      where: { id: group.id },
    });
    if (freshGroup.status !== "OPEN") {
      throw new DomainError(
        "GROUP_LOCKED",
        "Group order was finalized concurrently",
        409
      );
    }
    if (
      freshGroup.restaurantId &&
      freshGroup.restaurantId !== dish.restaurantId
    ) {
      throw new DomainError(
        "GROUP_RESTAURANT_MISMATCH",
        `Group order is locked to restaurant ${freshGroup.restaurantId}`,
        409
      );
    }
    if (!freshGroup.restaurantId) {
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { restaurantId: dish.restaurantId },
      });
    }

    await tx.groupOrderItem.upsert({
      where: {
        groupOrderId_participantId_dishId: {
          groupOrderId: group.id,
          participantId: participant.id,
          dishId: dish.id,
        },
      },
      update: {
        quantity: { increment: input.quantity },
      },
      create: {
        groupOrderId: group.id,
        participantId: participant.id,
        dishId: dish.id,
        quantity: input.quantity,
      },
    });

    await reconcileGroupPaymentsInTx(tx, group.id);
  });

  return getGroupOrderForMember(group.id, user.id);
}

export async function updateGroupOrderItem(
  groupId: string,
  user: AuthenticatedUser,
  itemId: string,
  input: { quantity: number }
) {
  const group = await loadAuthorizedGroup(groupId, user.id);
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot modify items after the group order is finalized",
      409
    );
  }

  const item = group.items.find((i) => i.id === itemId);
  if (!item) {
    throw new DomainError("ITEM_NOT_FOUND", "Group order item not found", 404);
  }

  const owner = group.participants.find((p) => p.id === item.participantId);
  if (group.organizerId !== user.id && owner?.userId !== user.id) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot modify another participant's items",
      403
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.groupOrderItem.update({
      where: { id: item.id },
      data: { quantity: input.quantity },
    });
    await reconcileGroupPaymentsInTx(tx, group.id);
  });

  return getGroupOrderForMember(group.id, user.id);
}

export async function removeGroupOrderItem(
  groupId: string,
  user: AuthenticatedUser,
  itemId: string
) {
  const group = await loadAuthorizedGroup(groupId, user.id);
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot remove items after the group order is finalized",
      409
    );
  }

  const item = group.items.find((i) => i.id === itemId);
  if (!item) {
    throw new DomainError("ITEM_NOT_FOUND", "Group order item not found", 404);
  }

  const owner = group.participants.find((p) => p.id === item.participantId);
  if (group.organizerId !== user.id && owner?.userId !== user.id) {
    throw new DomainError(
      "FORBIDDEN",
      "You cannot remove another participant's items",
      403
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.groupOrderItem.delete({ where: { id: item.id } });
    const remaining = await tx.groupOrderItem.count({
      where: { groupOrderId: group.id },
    });
    if (remaining === 0) {
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { restaurantId: null },
      });
    }
    await reconcileGroupPaymentsInTx(tx, group.id);
  });

  return getGroupOrderForMember(group.id, user.id);
}

export async function updateGroupSplitSettings(
  groupId: string,
  userId: string,
  input: {
    splitMode: GroupSplitMode;
    discountPaise?: number;
    includeOrganizer?: boolean;
  }
) {
  const group = await loadAuthorizedGroup(groupId, userId, {
    organizerOnly: true,
  });
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Cannot modify split settings on a closed group order",
      409
    );
  }

  await prisma.$transaction(async (tx) => {
    if (input.includeOrganizer === false) {
      const orgParticipant = group.participants.find((p) => p.isOrganizer);
      if (orgParticipant) {
        const orgItemCount = group.items.filter(
          (i) => i.participantId === orgParticipant.id
        ).length;
        if (orgItemCount > 0) {
          throw new DomainError(
            "ORGANIZER_HAS_ITEMS",
            "Remove organizer's dishes before excluding the organizer from the bill split",
            409
          );
        }
        await tx.groupParticipant.update({
          where: { id: orgParticipant.id },
          data: { isParticipating: false },
        });
      }
    } else if (input.includeOrganizer === true) {
      const orgParticipant = group.participants.find((p) => p.isOrganizer);
      if (orgParticipant) {
        await tx.groupParticipant.update({
          where: { id: orgParticipant.id },
          data: { isParticipating: true },
        });
      }
    }

    await tx.groupOrder.update({
      where: { id: group.id },
      data: {
        splitMode: input.splitMode,
        ...(input.discountPaise !== undefined
          ? { discountPaise: input.discountPaise }
          : {}),
      },
    });

    await reconcileGroupPaymentsInTx(tx, group.id);
  });

  return getGroupOrderForMember(group.id, userId);
}

/**
 * Only the organizer can finalize a group order, atomically claiming status OPEN -> FINALIZED
 * and loading participant-verified group items into the organizer's cart (never auto-places).
 */
export async function finalizeGroupOrderToOrganizerCart(
  groupId: string,
  organizer: AuthenticatedUser
) {
  const group = await loadAuthorizedGroup(groupId, organizer.id, {
    organizerOnly: true,
  });
  if (group.status !== "OPEN") {
    throw new DomainError(
      "GROUP_LOCKED",
      "Group order has already been finalized",
      409
    );
  }

  const participantById = new Map(
    group.participants.filter((p) => p.isActive).map((p) => [p.id, p])
  );
  const activeItems = group.items.filter((i) =>
    participantById.has(i.participantId)
  );

  if (activeItems.length === 0) {
    throw new DomainError(
      "EMPTY_GROUP_ORDER",
      "Cannot finalize an empty group order",
      400
    );
  }

  // Revalidate every group item strictly against its selecting participant's diet, allergens, & restaurant availability
  const aggregatedDishQty = new Map<string, number>();
  let targetRestaurantId: string | null = null;
  for (const item of activeItems) {
    const owner = participantById.get(item.participantId)!;
    const ownerProfile = resolveParticipantSafetyProfile(owner);
    const check = validateDishSafetyForUser(item.dish, item.dish.restaurant, {
      diet: ownerProfile.diet,
      allergens: ownerProfile.allergens,
    });
    if (!check.valid) {
      throw new DomainError(
        check.code ?? "SAFETY_VIOLATION",
        `${owner.name}'s selection "${item.dish.name}" failed validation: ${check.reason}`,
        check.code === "RESTAURANT_CLOSED" ? 409 : 422
      );
    }
    targetRestaurantId = item.dish.restaurantId;
    aggregatedDishQty.set(
      item.dishId,
      (aggregatedDishQty.get(item.dishId) ?? 0) + item.quantity
    );
  }

  const detailCheck = formatGroupOrderDetail(group, organizer.id);
  if (!detailCheck.split.reconcilesExact) {
    throw new DomainError(
      "SPLIT_MISMATCH",
      detailCheck.split.validationMessage ??
        "Cannot finalize because participant shares do not match total",
      409
    );
  }

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.groupOrder.updateMany({
      where: { id: group.id, status: "OPEN" },
      data: { status: "FINALIZED" },
    });
    if (claimed.count !== 1) {
      throw new DomainError(
        "GROUP_LOCKED",
        "Group order has already been finalized concurrently",
        409
      );
    }

    const cart = await tx.cart.upsert({
      where: { userId: organizer.id },
      update: {
        restaurantId: targetRestaurantId,
        groupOrderId: group.id,
      },
      create: {
        userId: organizer.id,
        restaurantId: targetRestaurantId,
        groupOrderId: group.id,
      },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cartItem.createMany({
      data: Array.from(aggregatedDishQty.entries()).map(([dishId, quantity]) => ({
        cartId: cart.id,
        dishId,
        quantity,
      })),
    });
  });

  const [updatedGroup, updatedCart] = await Promise.all([
    getGroupOrderForMember(group.id, organizer.id),
    getUserCart(organizer),
  ]);

  const pendingPaise = updatedGroup.paymentSummary.totalPendingPaise;
  const pendingPaymentWarning =
    pendingPaise > 0
      ? `Payment status notice: ${formatPaiseToInr(pendingPaise)} is still pending across participants. Pending shares are not automatically collected.`
      : null;

  return {
    group: updatedGroup,
    cart: updatedCart,
    paymentSummary: updatedGroup.paymentSummary,
    pendingPaymentWarning,
    message: pendingPaymentWarning
      ? `Group order loaded into organizer's cart. ${pendingPaymentWarning} Review bill split and explicitly confirm in chat before placing.`
      : "All participant payments settled. Group order loaded into organizer's cart — explicitly confirm in chat before placing.",
  };
}
