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
