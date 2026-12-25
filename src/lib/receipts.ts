import { jsPDF } from "jspdf";
import { prisma } from "./db";
import { DomainError } from "./errors";
import { calculateGroupBillSplit } from "./bill-splitter";

export interface ReceiptLineItemData {
  dishId: string;
  name: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface ReceiptGroupParticipantData {
  name: string;
  dietPreference: string;
  items: Array<{
    dishName: string;
    quantity: number;
    unitPriceInr: number;
    lineSubtotalInr: number;
  }>;
  itemSubtotalPaise: number;
  taxSharePaise: number;
  deliverySharePaise: number;
  discountSharePaise: number;
  payablePaise: number;
  paymentStatus: string;
  paymentReference?: string | null;
}

export interface ReceiptDocumentData {
  title: string;
  orderNumber: string;
  orderDate: string;
  orderStatus: string;
  restaurantName: string;
  restaurantAddress: string;
  customerName: string;
  deliveryAddress?: string | null;
  items: ReceiptLineItemData[];
  subtotalPaise: number;
  taxesPaise: number;
  deliveryFeePaise: number;
  discountPaise: number;
  finalTotalPaise: number;
  paymentStatus: string;
  paymentReference: string | null;
  groupSection?: {
    groupOrderId: string;
    groupTitle: string;
    splitMode: "ITEM_BASED" | "EQUAL";
    totalPaidPaise: number;
    totalPendingPaise: number;
    participants: ReceiptGroupParticipantData[];
  } | null;
}

function fmtInrPdf(paise: number): string {
  const neg = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return `${neg}INR ${(abs / 100).toFixed(2)}`;
}

export function renderReceiptPdfBuffer(data: ReceiptDocumentData): Buffer {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const left = 15;
  const right = 195;
  const maxWidth = right - left;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 280) {
      doc.addPage();
      y = 18;
    }
  };

  const writeWrapped = (
    text: string,
    x: number,
    width: number,
    lineHeight = 5
  ) => {
    const lines = doc.splitTextToSize(text, width) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 2);
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  // Header Branding
  doc.setFillColor(234, 88, 12);
  doc.rect(left, y - 5, maxWidth, 14, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("TWIGGY GENIE", left + 4, y + 3);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(data.title, right - 4, y + 3, { align: "right" });
  y += 16;

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Order ID: ${data.orderNumber}`, left, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Status: ${data.orderStatus.replace(/_/g, " ")}`, right, y, {
    align: "right",
  });
  y += 5.5;
  doc.text(`Order Date: ${new Date(data.orderDate).toLocaleString("en-IN")}`, left, y);
  doc.text(`Payment Status: ${data.paymentStatus}`, right, y, {
    align: "right",
  });
  y += 5.5;
  if (data.paymentReference) {
    doc.text(`Payment Ref: ${data.paymentReference}`, left, y);
    y += 5.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(left, y, right, y);
  y += 6;

  // Restaurant & Customer Blocks
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Restaurant Details", left, y);
  y += 4.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  writeWrapped(`Name: ${data.restaurantName}`, left, maxWidth);
  writeWrapped(`Location: ${data.restaurantAddress}`, left, maxWidth);

  y += 1.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Customer Details", left, y);
  y += 4.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  writeWrapped(`Customer: ${data.customerName}`, left, maxWidth);
  if (data.deliveryAddress) {
    writeWrapped(`Delivery Address: ${data.deliveryAddress}`, left, maxWidth);
  }

  y += 2;
  ensureSpace(16);
  doc.setFillColor(248, 250, 252);
  doc.rect(left, y - 4, maxWidth, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("Dish", left + 2, y);
  doc.text("Qty", 132, y, { align: "right" });
  doc.text("Unit Price", 162, y, { align: "right" });
  doc.text("Total", right - 2, y, { align: "right" });
  y += 6;

  doc.setFont("helvetica", "normal");
  for (const item of data.items) {
    const nameLines = doc.splitTextToSize(item.name, 98) as string[];
    const rowHeight = Math.max(5.5, nameLines.length * 4.5 + 1.5);
    ensureSpace(rowHeight + 2);
    doc.text(nameLines, left + 2, y);
    doc.text(String(item.quantity), 132, y, { align: "right" });
    doc.text(fmtInrPdf(Math.round(item.unitPriceInr * 100)), 162, y, {
      align: "right",
    });
    doc.text(fmtInrPdf(Math.round(item.lineTotalInr * 100)), right - 2, y, {
      align: "right",
    });
    y += rowHeight;
  }

  ensureSpace(34);
  doc.line(left, y, right, y);
  y += 6;

  const drawTotalRow = (label: string, value: string, bold = false) => {
    ensureSpace(6);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(bold ? 10.5 : 9);
    doc.text(label, 120, y);
    doc.text(value, right - 2, y, { align: "right" });
    y += bold ? 6.5 : 5;
  };

  drawTotalRow("Item Subtotal", fmtInrPdf(data.subtotalPaise));
  drawTotalRow("Taxes (5% GST)", fmtInrPdf(data.taxesPaise));
  drawTotalRow(
    "Delivery Fee",
    data.deliveryFeePaise === 0 ? "INR 0.00 (Free)" : fmtInrPdf(data.deliveryFeePaise)
  );
  if (data.discountPaise > 0) {
    drawTotalRow("Discount", `-${fmtInrPdf(data.discountPaise)}`);
  }
  doc.line(120, y - 1, right, y - 1);
  y += 2;
  drawTotalRow("Final Total", fmtInrPdf(data.finalTotalPaise), true);

  // Group Order Participant Breakdown Section
  if (data.groupSection) {
    y += 3;
    ensureSpace(22);
    doc.setDrawColor(234, 88, 12);
    doc.line(left, y, right, y);
    y += 6;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    writeWrapped(
      `Group Order: ${data.groupSection.groupTitle} (${data.groupSection.groupOrderId})`,
      left,
      maxWidth,
      5.5
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      `Split Method: ${
        data.groupSection.splitMode === "EQUAL" ? "Equal Split" : "Item-Based Split"
      }`,
      left,
      y
    );
    y += 5;
    doc.text(
      `Group Paid: ${fmtInrPdf(data.groupSection.totalPaidPaise)}  |  Pending: ${fmtInrPdf(data.groupSection.totalPendingPaise)}`,
      left,
      y
    );
    y += 6;

    for (const part of data.groupSection.participants) {
      ensureSpace(20);
      doc.setFillColor(248, 250, 252);
      doc.rect(left, y - 3.5, maxWidth, 6, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(
        `${part.name} (${part.dietPreference}) - Status: ${part.paymentStatus}`,
        left + 2,
        y
      );
      doc.text(`Payable: ${fmtInrPdf(part.payablePaise)}`, right - 2, y, {
        align: "right",
      });
      y += 5.5;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      if (part.items.length === 0) {
        doc.text("No individual dishes selected", left + 4, y);
        y += 4.5;
      } else {
        for (const pi of part.items) {
          ensureSpace(5);
          writeWrapped(
            `  ${pi.quantity}x ${pi.dishName} @ INR ${pi.unitPriceInr.toFixed(2)} = ${fmtInrPdf(pi.lineSubtotalInr * 100)}`,
            left + 2,
            maxWidth - 4,
            4.3
          );
        }
      }
      doc.text(
        `Subtotal: ${fmtInrPdf(part.itemSubtotalPaise)} | Tax Share: ${fmtInrPdf(part.taxSharePaise)} | Delivery Share: ${fmtInrPdf(part.deliverySharePaise)}${
          part.discountSharePaise > 0
            ? ` | Discount Share: -${fmtInrPdf(part.discountSharePaise)}`
            : ""
        }`,
        left + 4,
        y
      );
      y += 4.5;
      if (part.paymentReference) {
        doc.text(`Payment Ref: ${part.paymentReference}`, left + 4, y);
        y += 4.5;
      }
      y += 1.5;
    }
  }

  y += 4;
  ensureSpace(10);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "Generated by Twiggy Genie using immutable historical order snapshots.",
    left,
    y
  );

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}

interface SnapshotShape {
  customerName?: string;
  restaurantName?: string;
  restaurantCity?: string;
  restaurantCuisine?: string;
  deliveryAddress?: string;
  subtotalInr?: number;
  taxesInr?: number;
  deliveryFeeInr?: number;
  discountPaise?: number;
  totalPaise?: number;
  totalInr?: number;
  paymentStatus?: string;
  paymentReference?: string;
  items?: Array<{
    dishId: string;
    dishName: string;
    unitPriceInr: number;
    quantity: number;
    lineTotalInr: number;
  }>;
  groupOrderId?: string;
}

export async function generateOrderReceiptPdf(
  viewerUserId: string,
  orderIdOrNumber: string
): Promise<{ filename: string; pdfBuffer: Buffer; receiptData: ReceiptDocumentData }> {
  const order = await prisma.order.findFirst({
    where: {
      OR: [{ id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }],
    },
    include: {
      user: { select: { email: true, profile: { select: { fullName: true } } } },
      restaurant: true,
      items: { orderBy: { id: "asc" } },
    },
  });

  if (!order) {
    throw new DomainError("ORDER_NOT_FOUND", "Order not found", 404);
  }

  const linkedGroup = await prisma.groupOrder.findFirst({
    where: { finalizedOrderId: order.id },
    include: {
      restaurant: true,
      participants: {
        where: { isActive: true },
        include: {
          user: { include: { preferences: true } },
          payments: { orderBy: { createdAt: "desc" } },
        },
        orderBy: { createdAt: "asc" },
      },
      items: {
        include: { dish: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const isOwner = order.userId === viewerUserId;
  const isGroupMember = Boolean(
    linkedGroup &&
      (linkedGroup.organizerId === viewerUserId ||
        linkedGroup.participants.some(
          (p) => p.isActive && p.userId === viewerUserId
        ))
  );

  if (!isOwner && !isGroupMember) {
    throw new DomainError(
      "FORBIDDEN",
      "You do not have permission to download this order receipt",
      403
    );
  }

  const snap =
    order.receiptSnapshotJson && typeof order.receiptSnapshotJson === "object"
      ? (order.receiptSnapshotJson as SnapshotShape)
      : null;

  // Strictly use historical OrderItem.unitPrice & stored Order totals (never current Dish.price)
  const items: ReceiptLineItemData[] =
    snap?.items && snap.items.length > 0
      ? snap.items.map((si) => ({
          dishId: si.dishId,
          name: si.dishName,
          quantity: si.quantity,
          unitPriceInr: si.unitPriceInr,
          lineTotalInr: si.lineTotalInr,
        }))
      : order.items.map((oi) => ({
          dishId: oi.dishId,
          name: oi.dishName,
          quantity: oi.quantity,
          unitPriceInr: oi.unitPrice,
          lineTotalInr: oi.unitPrice * oi.quantity,
        }));

  const taxesPaise =
    snap?.taxesInr != null
      ? snap.taxesInr * 100
      : Math.max(0, order.totalAmount - order.subtotalAmount - order.deliveryFee) *
        100;
  const subtotalPaise = (snap?.subtotalInr ?? order.subtotalAmount) * 100;
  const deliveryFeePaise = (snap?.deliveryFeeInr ?? order.deliveryFee) * 100;
  const baseDiscountPaise = snap?.discountPaise ?? 0;

  // Map stored historical prices by dishId so group receipts never re-read changed catalog prices
  const historicalUnitPriceByDish = new Map(
    items.map((i) => [i.dishId, i.unitPriceInr * 100])
  );

  let groupSection: ReceiptDocumentData["groupSection"] = null;
  let finalTotalPaise =
    snap?.totalPaise ?? (snap?.totalInr ?? order.totalAmount) * 100;
  let discountPaise = Math.min(
    Math.max(0, baseDiscountPaise),
    subtotalPaise + taxesPaise + deliveryFeePaise
  );

  if (linkedGroup) {
    const effectiveDiscountPaise =
      snap?.discountPaise != null ? snap.discountPaise : linkedGroup.discountPaise;
    const split = calculateGroupBillSplit({
      participants: linkedGroup.participants.map((p) => ({
        id: p.id,
        name: p.name,
        userId: p.userId,
        isOrganizer: p.isOrganizer,
        isParticipating: p.isParticipating,
        isActive: p.isActive,
      })),
      items: linkedGroup.items.map((i) => ({
        itemId: i.id,
        participantId: i.participantId,
        dishId: i.dishId,
        dishName: i.dish.name,
        unitPricePaise:
          historicalUnitPriceByDish.get(i.dishId) ?? i.dish.price * 100,
        quantity: i.quantity,
      })),
      splitMode: linkedGroup.splitMode,
      discountPaise: effectiveDiscountPaise,
    });

    const participantById = new Map(
      linkedGroup.participants.map((p) => [p.id, p])
    );

    const participantsData: ReceiptGroupParticipantData[] =
      split.participants.map((sp) => {
        const dbPart = participantById.get(sp.participantId);
        const latestPay = dbPart?.payments?.[0] ?? null;
        return {
          name: sp.name,
          dietPreference:
            dbPart?.dietPreference ??
            dbPart?.user?.preferences?.diet ??
            "veg",
          items: sp.items.map((it) => ({
            dishName: it.dishName,
            quantity: it.quantity,
            unitPriceInr: it.unitPriceInr,
            lineSubtotalInr: it.lineSubtotalPaise / 100,
          })),
          itemSubtotalPaise: sp.itemSubtotalPaise,
          taxSharePaise: sp.taxSharePaise,
          deliverySharePaise: sp.deliverySharePaise,
          discountSharePaise: sp.discountSharePaise,
          payablePaise: sp.payablePaise,
          paymentStatus: dbPart?.paymentStatus ?? "PENDING",
          paymentReference: latestPay?.transactionRef
            ? latestPay.transactionRef.replace(/^DEMO-/i, "PAY-")
            : null,
        };
      });

    const totalPaidPaise = Math.min(
      split.finalTotalPaise,
      linkedGroup.participants.reduce(
        (sum, p) =>
          sum +
          p.payments
            .filter((pay) => pay.status === "PAID")
            .reduce((s, r) => s + r.amountPaise, 0),
        0
      )
    );

    groupSection = {
      groupOrderId: linkedGroup.id,
      groupTitle: linkedGroup.title,
      splitMode: linkedGroup.splitMode,
      totalPaidPaise,
      totalPendingPaise: Math.max(0, split.finalTotalPaise - totalPaidPaise),
      participants: participantsData,
    };

    finalTotalPaise = split.finalTotalPaise;
    discountPaise = split.discountPaise;
  }

  const receiptData: ReceiptDocumentData = {
    title: linkedGroup ? "Group Order Receipt" : "Official Order Receipt",
    orderNumber: order.orderNumber,
    orderDate: order.createdAt.toISOString(),
    orderStatus: order.status,
    restaurantName: snap?.restaurantName ?? order.restaurant.name,
    restaurantAddress: `${snap?.restaurantCity ?? order.restaurant.city} (${snap?.restaurantCuisine ?? order.restaurant.cuisine})`,
    customerName:
      snap?.customerName ??
      order.user.profile?.fullName?.trim() ??
      "Twiggy Customer",
    deliveryAddress: isOwner
      ? snap?.deliveryAddress ?? order.deliveryAddress
      : "Organizer Delivery Address (Group Order)",
    items,
    subtotalPaise,
    taxesPaise,
    deliveryFeePaise,
    discountPaise,
    finalTotalPaise,
    paymentStatus:
      groupSection
        ? groupSection.totalPendingPaise === 0 && finalTotalPaise > 0
          ? "PAID"
          : groupSection.totalPaidPaise > 0
            ? "PARTIAL"
            : "PENDING"
        : snap?.paymentStatus ?? "CONFIRMED",
    paymentReference:
      snap?.paymentReference ??
      order.confirmationId.slice(0, 12).toUpperCase(),
    groupSection,
  };

  return {
    filename: `twiggy-receipt-${order.orderNumber}.pdf`,
    pdfBuffer: renderReceiptPdfBuffer(receiptData),
    receiptData,
  };
}

export async function generateGroupReceiptPdf(
  viewerUserId: string,
  groupId: string
): Promise<{ filename: string; pdfBuffer: Buffer; receiptData: ReceiptDocumentData }> {
  const group = await prisma.groupOrder.findUnique({
    where: { id: groupId },
    include: {
      organizer: { select: { email: true, profile: { select: { fullName: true } } } },
      restaurant: true,
      participants: {
        where: { isActive: true },
        include: {
          user: { include: { preferences: true } },
          payments: { orderBy: { createdAt: "desc" } },
        },
        orderBy: { createdAt: "asc" },
      },
      items: {
        include: { dish: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!group) {
    throw new DomainError("GROUP_NOT_FOUND", "Group order not found", 404);
  }

  const isAuthorized =
    group.organizerId === viewerUserId ||
    group.participants.some((p) => p.isActive && p.userId === viewerUserId);
  if (!isAuthorized) {
    throw new DomainError(
      "FORBIDDEN",
      "Only active participants or the organizer can download this group receipt",
      403
    );
  }

  if (group.finalizedOrderId) {
    return generateOrderReceiptPdf(viewerUserId, group.finalizedOrderId);
  }

  if (group.items.length === 0) {
    throw new DomainError(
      "EMPTY_GROUP_ORDER",
      "Add dishes before downloading a group receipt",
      400
    );
  }

  const split = calculateGroupBillSplit({
    participants: group.participants.map((p) => ({
      id: p.id,
      name: p.name,
      userId: p.userId,
      isOrganizer: p.isOrganizer,
      isParticipating: p.isParticipating,
      isActive: p.isActive,
    })),
    items: group.items.map((i) => ({
      itemId: i.id,
      participantId: i.participantId,
      dishId: i.dishId,
      dishName: i.dish.name,
      unitPricePaise: i.dish.price * 100,
      quantity: i.quantity,
    })),
    splitMode: group.splitMode,
    discountPaise: group.discountPaise,
  });

  const aggMap = new Map<string, ReceiptLineItemData>();
  for (const it of group.items) {
    const prev = aggMap.get(it.dishId);
    if (prev) {
      prev.quantity += it.quantity;
      prev.lineTotalInr += it.dish.price * it.quantity;
    } else {
      aggMap.set(it.dishId, {
        dishId: it.dishId,
        name: it.dish.name,
        quantity: it.quantity,
        unitPriceInr: it.dish.price,
        lineTotalInr: it.dish.price * it.quantity,
      });
    }
  }

  const partMap = new Map(group.participants.map((p) => [p.id, p]));
  const totalPaidPaise = Math.min(
    split.finalTotalPaise,
    group.participants.reduce(
      (sum, p) =>
        sum +
        p.payments
          .filter((pay) => pay.status === "PAID")
          .reduce((s, r) => s + r.amountPaise, 0),
      0
    )
  );

  const receiptData: ReceiptDocumentData = {
    title: "Group Order Summary Receipt",
    orderNumber: `GRP-${group.inviteCode}`,
    orderDate: group.createdAt.toISOString(),
    orderStatus: group.status,
    restaurantName: group.restaurant?.name ?? "Restaurant Pending",
    restaurantAddress: group.restaurant
      ? `${group.restaurant.city} (${group.restaurant.cuisine})`
      : "City Pending",
    customerName: group.organizer.profile?.fullName?.trim() || "Group Organizer",
    deliveryAddress: null,
    items: [...aggMap.values()],
    subtotalPaise: split.subtotalPaise,
    taxesPaise: split.taxesPaise,
    deliveryFeePaise: split.deliveryFeePaise,
    discountPaise: split.discountPaise,
    finalTotalPaise: split.finalTotalPaise,
    paymentStatus:
      totalPaidPaise === split.finalTotalPaise && split.finalTotalPaise > 0
        ? "PAID"
        : totalPaidPaise > 0
          ? "PARTIAL"
          : "PENDING",
    paymentReference: group.inviteCode,
    groupSection: {
      groupOrderId: group.id,
      groupTitle: group.title,
      splitMode: group.splitMode,
      totalPaidPaise,
      totalPendingPaise: Math.max(0, split.finalTotalPaise - totalPaidPaise),
      participants: split.participants.map((sp) => {
        const dbPart = partMap.get(sp.participantId);
        const latest = dbPart?.payments?.[0] ?? null;
        return {
          name: sp.name,
          dietPreference:
            dbPart?.dietPreference ?? dbPart?.user?.preferences?.diet ?? "veg",
          items: sp.items.map((pi) => ({
            dishName: pi.dishName,
            quantity: pi.quantity,
            unitPriceInr: pi.unitPriceInr,
            lineSubtotalInr: pi.lineSubtotalPaise / 100,
          })),
          itemSubtotalPaise: sp.itemSubtotalPaise,
          taxSharePaise: sp.taxSharePaise,
          deliverySharePaise: sp.deliverySharePaise,
          discountSharePaise: sp.discountSharePaise,
          payablePaise: sp.payablePaise,
          paymentStatus: dbPart?.paymentStatus ?? "PENDING",
          paymentReference: latest?.transactionRef
            ? latest.transactionRef.replace(/^DEMO-/i, "PAY-")
            : null,
        };
      }),
    },
  };

  return {
    filename: `twiggy-group-receipt-${group.inviteCode}.pdf`,
    pdfBuffer: renderReceiptPdfBuffer(receiptData),
    receiptData,
  };
}
