import { describe, expect, it } from "vitest";
import { normalizeAllergenList, normalizeAllergenName } from "@twiggy/shared";
import { calculateDeliveryETA, haversineDistanceKm } from "@/lib/eta";
import {
  calculateCartTotal,
  calculateMaxAffordableSubtotal,
  calculateMaxAffordableUnitPrice,
} from "@/lib/pricing";
import {
  validateAllergens,
  validateBudget,
  validateDiet,
  validateJainEligibility,
  validateRestaurantAvailability,
} from "@/lib/safety";

describe("Backend safety guardrails, ETA & pricing", () => {
  it("normalizes equivalent allergen names accurately", () => {
    expect(normalizeAllergenName("peanuts")).toBe("peanut");
    expect(normalizeAllergenName("Tree Nuts")).toBe("tree_nut");
    expect(normalizeAllergenList(["peanuts", "PEANUT", "dairy", "eggs"])).toEqual([
      "peanut",
      "dairy",
      "egg",
    ]);
  });

  it("enforces diet rules across veg, jain, eggetarian, and nonveg", () => {
    const vegDish = { id: "D1", name: "Idli", vegType: "veg" as const };
    const eggDish = { id: "D2", name: "Egg Rice", vegType: "egg" as const };
    const meatDish = { id: "D3", name: "Chicken", vegType: "nonveg" as const };

    expect(validateDiet(vegDish, "veg").valid).toBe(true);
    expect(validateDiet(eggDish, "veg").valid).toBe(false);
    expect(validateDiet(meatDish, "veg").valid).toBe(false);

    expect(validateDiet(eggDish, "eggetarian").valid).toBe(true);
    expect(validateDiet(meatDish, "eggetarian").valid).toBe(false);

    expect(validateDiet(meatDish, "nonveg").valid).toBe(true);
  });

  it("enforces explicit Jain eligibility", () => {
    const jainDish = {
      id: "D1",
      name: "Plain Dosa",
      vegType: "veg" as const,
      jainFriendly: true,
    };
    const nonJainVegDish = {
      id: "D2",
      name: "Dal Makhani",
      vegType: "veg" as const,
      jainFriendly: false,
    };

    expect(validateJainEligibility(jainDish, "jain").valid).toBe(true);
    expect(validateJainEligibility(nonJainVegDish, "jain").valid).toBe(false);
    expect(validateJainEligibility(nonJainVegDish, "veg").valid).toBe(true);
  });

  it("rejects restricted allergens and unknown/missing allergen metadata", () => {
    const peanutDish = {
      id: "D10",
      name: "Peanut Chikki",
      allergens: ["peanut"],
      allergensVerified: true,
    };
    const unverifiedDish = {
      id: "D9999",
      name: "Mystery Dish",
      allergens: [],
      allergensVerified: false,
    };
    const nullAllergensDish = {
      id: "D9998",
      name: "Null Dish",
      allergens: null,
      allergensVerified: true,
    };
    const safeVerifiedDish = {
      id: "D1",
      name: "Steam Idli",
      allergens: [],
      allergensVerified: true,
    };

    expect(validateAllergens(peanutDish, ["peanuts"]).valid).toBe(false);
    expect(validateAllergens(unverifiedDish, ["peanut"]).valid).toBe(false);
    expect(validateAllergens(nullAllergensDish, []).valid).toBe(false);
    expect(validateAllergens(safeVerifiedDish, ["sesame"]).valid).toBe(false);
    expect(validateAllergens(safeVerifiedDish, ["peanuts", "dairy"]).valid).toBe(
      true
    );
  });

  it("validates restaurant availability and budget limits", () => {
    expect(
      validateRestaurantAvailability({
        id: "R013",
        name: "Closed Kitchen",
        isOpen: false,
      }).valid
    ).toBe(false);
    expect(validateBudget(600, 500).valid).toBe(false);
    expect(validateBudget(450, 500).valid).toBe(true);
  });

  it("computes deterministic delivery ETA with coordinates and city fallback", () => {
    const eta1 = calculateDeliveryETA({
      prepMinutes: 15,
      restaurantLat: 12.9716,
      restaurantLng: 77.5946,
      restaurantCity: "Bengaluru",
      userCity: "Bengaluru",
    });
    const eta2 = calculateDeliveryETA({
      prepMinutes: 15,
      restaurantLat: 12.9716,
      restaurantLng: 77.5946,
      restaurantCity: "Bengaluru",
      userCity: "Bengaluru",
    });
    expect(eta1).toEqual(eta2);
    expect(eta1.usedFallbackCoordinates).toBe(true);
    expect(eta1.etaMinutes).toBe(eta1.prepMinutes + eta1.travelMinutes);

    const exactDist = haversineDistanceKm(
      { lat: 12.9716, lng: 77.5946 },
      { lat: 12.9352, lng: 77.6245 }
    );
    expect(exactDist).toBeGreaterThan(4);
    expect(exactDist).toBeLessThan(7);
  });

  it("computes server-side cart totals deterministically", () => {
    expect(calculateCartTotal([{ unitPrice: 200, quantity: 2 }])).toEqual({
      subtotal: 400,
      taxes: 20,
      deliveryFee: 40,
      total: 460,
      itemCount: 2,
    });

    expect(calculateCartTotal([{ unitPrice: 300, quantity: 2 }])).toEqual({
      subtotal: 600,
      taxes: 30,
      deliveryFee: 0,
      total: 630,
      itemCount: 2,
    });
  });

  it("computes exact affordable subtotals and unit prices inclusive of 5% GST and ₹40/free delivery thresholds", () => {
    // Intent #1 ₹300 budget: ₹248 subtotal + ₹12 tax + ₹40 delivery = ₹300; ₹249 exceeds ₹300
    expect(calculateMaxAffordableSubtotal(300)).toBe(248);
    expect(calculateCartTotal([{ unitPrice: 248, quantity: 1 }]).total).toBe(300);
    expect(calculateCartTotal([{ unitPrice: 249, quantity: 1 }]).total).toBe(301);

    // Just below budget boundary (₹247 -> ₹299)
    expect(calculateCartTotal([{ unitPrice: 247, quantity: 1 }]).total).toBe(299);

    // Multi-quantity unit pricing under ₹300 total
    expect(calculateMaxAffordableUnitPrice(300, 2)).toBe(124);
    expect(calculateCartTotal([{ unitPrice: 124, quantity: 2 }]).total).toBe(300);
    expect(calculateMaxAffordableUnitPrice(300, 3)).toBe(82);
    expect(calculateCartTotal([{ unitPrice: 82, quantity: 3 }]).total).toBe(298);
    expect(calculateCartTotal([{ unitPrice: 83, quantity: 3 }]).total).toBe(301);

    // Accounting for existing cart subtotal
    expect(calculateMaxAffordableUnitPrice(300, 1, 150)).toBe(98);
    expect(calculateCartTotal([{ unitPrice: 248, quantity: 1 }]).total).toBe(300);

    // Free delivery threshold at ₹500 subtotal (₹499 pays ₹40 delivery -> ₹564; ₹500 pays ₹0 -> ₹525)
    expect(calculateCartTotal([{ unitPrice: 499, quantity: 1 }]).deliveryFee).toBe(40);
    expect(calculateCartTotal([{ unitPrice: 499, quantity: 1 }]).total).toBe(564);
    expect(calculateCartTotal([{ unitPrice: 500, quantity: 1 }]).deliveryFee).toBe(0);
    expect(calculateCartTotal([{ unitPrice: 500, quantity: 1 }]).total).toBe(525);
    expect(calculateMaxAffordableSubtotal(520)).toBe(457);
    expect(calculateMaxAffordableSubtotal(525)).toBe(500);
    expect(calculateMaxAffordableSubtotal(563)).toBe(536);

    // Tight budget below minimum deliverable order (₹40 delivery alone leaves ₹0 subtotal)
    expect(calculateMaxAffordableSubtotal(40)).toBe(0);
  });
});
