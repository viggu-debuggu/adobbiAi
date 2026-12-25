export interface PricedCartLine {
  unitPrice: number;
  quantity: number;
}

export interface CartTotalsBreakdown {
  subtotal: number;
  taxes: number;
  deliveryFee: number;
  total: number;
  itemCount: number;
}

const GST_RATE = 0.05;
const FREE_DELIVERY_THRESHOLD = 500;
const STANDARD_DELIVERY_FEE = 40;

export const PRICING_CONSTANTS = {
  gstRate: GST_RATE,
  freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
  standardDeliveryFee: STANDARD_DELIVERY_FEE,
} as const;

/**
 * Computes authoritative cart totals purely from backend dish prices.
 */
export function calculateCartTotal(items: PricedCartLine[]): CartTotalsBreakdown {
  let subtotal = 0;
  let itemCount = 0;

  for (const item of items) {
    subtotal += item.unitPrice * item.quantity;
    itemCount += item.quantity;
  }

  if (subtotal === 0) {
    return {
      subtotal: 0,
      taxes: 0,
      deliveryFee: 0,
      total: 0,
      itemCount: 0,
    };
  }

  const taxes = Math.round(subtotal * GST_RATE);
  const deliveryFee =
    subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
  const total = subtotal + taxes + deliveryFee;

  return {
    subtotal,
    taxes,
    deliveryFee,
    total,
    itemCount,
  };
}

/**
 * Computes the maximum item subtotal (in INR) whose complete payable total
 * (subtotal + 5% GST + ₹40 delivery under ₹500) stays <= maxTotalBudget.
 */
export function calculateMaxAffordableSubtotal(maxTotalBudget: number): number {
  if (!Number.isFinite(maxTotalBudget) || maxTotalBudget <= 0) {
    return 0;
  }
  const budget = Math.floor(maxTotalBudget);

  // Regime 1: subtotal < FREE_DELIVERY_THRESHOLD (standard delivery fee applies)
  let best = Math.min(
    FREE_DELIVERY_THRESHOLD - 1,
    Math.max(0, Math.floor((budget - STANDARD_DELIVERY_FEE) / (1 + GST_RATE)) + 2)
  );
  while (best > 0 && calculateCartTotal([{ unitPrice: best, quantity: 1 }]).total > budget) {
    best--;
  }

  // Regime 2: subtotal >= FREE_DELIVERY_THRESHOLD (delivery fee = 0)
  const thresholdTotal = calculateCartTotal([
    { unitPrice: FREE_DELIVERY_THRESHOLD, quantity: 1 },
  ]).total;
  if (budget >= thresholdTotal) {
    let freeDeliveryBest = Math.floor(budget / (1 + GST_RATE)) + 2;
    while (
      freeDeliveryBest >= FREE_DELIVERY_THRESHOLD &&
      calculateCartTotal([{ unitPrice: freeDeliveryBest, quantity: 1 }]).total > budget
    ) {
      freeDeliveryBest--;
    }
    if (freeDeliveryBest >= FREE_DELIVERY_THRESHOLD && freeDeliveryBest > best) {
      best = freeDeliveryBest;
    }
  }

  return Math.max(0, best);
}

/**
 * Computes the maximum affordable per-unit price for adding `quantity` units
 * given an inclusive max total budget and optional existing cart subtotal.
 */
export function calculateMaxAffordableUnitPrice(
  maxTotalBudget: number,
  quantity: number,
  existingSubtotal = 0
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return 0;
  }
  const qty = Math.floor(quantity);
  const safeExisting = Math.max(0, Math.floor(existingSubtotal));
  const maxSubtotal = calculateMaxAffordableSubtotal(maxTotalBudget);
  let maxUnit = Math.floor(Math.max(0, maxSubtotal - safeExisting) / qty);

  while (
    maxUnit > 0 &&
    calculateCartTotal([{ unitPrice: safeExisting + maxUnit * qty, quantity: 1 }])
      .total > maxTotalBudget
  ) {
    maxUnit--;
  }

  return Math.max(0, maxUnit);
}

export interface DiscountedPaiseTotals {
  preDiscountTotalPaise: number;
  discountPaise: number;
  finalTotalPaise: number;
  discountInr: number;
  finalTotalInr: number;
}

/**
 * Applies an integer-paise discount deterministically and clamps it so it never
 * turns negative or exceeds the pre-discount payable total.
 */
export function applyDiscountPaiseToTotals(
  totals: CartTotalsBreakdown,
  rawDiscountPaise: number | null | undefined
): DiscountedPaiseTotals {
  const preDiscountTotalPaise = Math.max(0, Math.round(totals.total * 100));
  const requested = Math.max(0, Math.round(rawDiscountPaise ?? 0));
  const discountPaise = Math.min(requested, preDiscountTotalPaise);
  const finalTotalPaise = preDiscountTotalPaise - discountPaise;

  return {
    preDiscountTotalPaise,
    discountPaise,
    finalTotalPaise,
    discountInr: Math.round(discountPaise / 100),
    finalTotalInr: Math.max(0, Math.round(finalTotalPaise / 100)),
  };
}
