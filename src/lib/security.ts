import crypto from "node:crypto";

export function generateConfirmationId(): string {
  return `CNF-${crypto.randomBytes(16).toString("base64url")}`;
}

export function hashConfirmationId(confirmationId: string): string {
  return crypto
    .createHash("sha256")
    .update(confirmationId.trim())
    .digest("hex");
}

export function generateOrderNumber(): string {
  return `TWG-${crypto.randomBytes(9).toString("base64url").toUpperCase()}`;
}

export interface CartSnapshotInput {
  userId: string;
  restaurantId: string;
  deliveryAddress: string;
  totalAmount: number;
  discountPaise?: number;
  items: Array<{
    dishId: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export function computeCartSnapshotHash(input: CartSnapshotInput): string {
  const canonical = {
    userId: input.userId,
    restaurantId: input.restaurantId,
    deliveryAddress: input.deliveryAddress.trim(),
    totalAmount: input.totalAmount,
    ...(input.discountPaise && input.discountPaise > 0
      ? { discountPaise: input.discountPaise }
      : {}),
    items: [...input.items]
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId)),
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
}
