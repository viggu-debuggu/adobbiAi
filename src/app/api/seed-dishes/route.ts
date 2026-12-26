import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

const CATALOG = [
  { key: "paneer-biryani", name: "Paneer Biryani", vegType: "veg", jainFriendly: false, spiceLevel: 3, allergens: ["dairy"], price: 249, prepMinutes: 20, rating: 4.7, kcal: 460, protein: 18, carbs: 58, fat: 16 },
  { key: "veg-dum-biryani", name: "Veg Dum Biryani", vegType: "veg", jainFriendly: false, spiceLevel: 3, allergens: ["dairy"], price: 219, prepMinutes: 20, rating: 4.6, kcal: 420, protein: 11, carbs: 64, fat: 13 },
  { key: "chicken-biryani", name: "Hyderabadi Chicken Biryani", vegType: "nonveg", jainFriendly: false, spiceLevel: 4, allergens: ["dairy"], price: 299, prepMinutes: 25, rating: 4.8, kcal: 540, protein: 32, carbs: 56, fat: 20 },
  { key: "paneer-butter-masala", name: "Paneer Butter Masala", vegType: "veg", jainFriendly: true, spiceLevel: 2, allergens: ["dairy"], price: 239, prepMinutes: 18, rating: 4.7, kcal: 390, protein: 16, carbs: 22, fat: 26 },
  { key: "dal-makhani", name: "Dal Makhani", vegType: "veg", jainFriendly: true, spiceLevel: 2, allergens: ["dairy"], price: 199, prepMinutes: 18, rating: 4.6, kcal: 330, protein: 14, carbs: 38, fat: 14 },
  { key: "butter-naan", name: "Butter Naan", vegType: "veg", jainFriendly: true, spiceLevel: 0, allergens: ["dairy", "gluten"], price: 59, prepMinutes: 10, rating: 4.5, kcal: 210, protein: 6, carbs: 34, fat: 6 },
  { key: "masala-dosa", name: "Masala Dosa", vegType: "veg", jainFriendly: false, spiceLevel: 2, allergens: [], price: 129, prepMinutes: 15, rating: 4.7, kcal: 340, protein: 8, carbs: 54, fat: 10 },
  { key: "idli-sambar", name: "Steamed Idli Sambar", vegType: "veg", jainFriendly: true, spiceLevel: 1, allergens: [], price: 89, prepMinutes: 12, rating: 4.6, kcal: 175, protein: 6, carbs: 34, fat: 2 },
  { key: "margherita-pizza", name: "Margherita Pizza", vegType: "veg", jainFriendly: true, spiceLevel: 1, allergens: ["dairy", "gluten"], price: 259, prepMinutes: 20, rating: 4.5, kcal: 480, protein: 18, carbs: 58, fat: 19 },
  { key: "veg-cheese-burger", name: "Crispy Veg Cheese Burger", vegType: "veg", jainFriendly: false, spiceLevel: 2, allergens: ["dairy", "gluten"], price: 159, prepMinutes: 15, rating: 4.4, kcal: 390, protein: 12, carbs: 46, fat: 17 },
  { key: "veg-hakka-noodles", name: "Veg Hakka Noodles", vegType: "veg", jainFriendly: false, spiceLevel: 3, allergens: ["gluten", "soy"], price: 189, prepMinutes: 16, rating: 4.5, kcal: 360, protein: 9, carbs: 56, fat: 11 },
  { key: "chole-bhature", name: "Chole Bhature", vegType: "veg", jainFriendly: false, spiceLevel: 3, allergens: ["gluten"], price: 169, prepMinutes: 15, rating: 4.6, kcal: 490, protein: 13, carbs: 66, fat: 19 },
  { key: "cucumber-mint-salad", name: "Fresh Cucumber Mint Salad", vegType: "veg", jainFriendly: true, spiceLevel: 0, allergens: [], price: 119, prepMinutes: 10, rating: 4.6, kcal: 120, protein: 4, carbs: 18, fat: 3 },
  { key: "clear-veg-soup", name: "Clear Vegetable Soup", vegType: "veg", jainFriendly: true, spiceLevel: 1, allergens: [], price: 109, prepMinutes: 10, rating: 4.5, kcal: 110, protein: 4, carbs: 16, fat: 2 },
  { key: "sprout-chaat-bowl", name: "Protein Sprout Chaat Bowl", vegType: "veg", jainFriendly: true, spiceLevel: 2, allergens: [], price: 139, prepMinutes: 10, rating: 4.7, kcal: 170, protein: 11, carbs: 26, fat: 2 },
  { key: "gulab-jamun", name: "Gulab Jamun (2 pcs)", vegType: "veg", jainFriendly: true, spiceLevel: 0, allergens: ["dairy", "gluten"], price: 99, prepMinutes: 8, rating: 4.8, kcal: 280, protein: 4, carbs: 44, fat: 10 },
  { key: "filter-coffee", name: "South Indian Filter Coffee", vegType: "veg", jainFriendly: true, spiceLevel: 0, allergens: ["dairy"], price: 69, prepMinutes: 8, rating: 4.7, kcal: 95, protein: 3, carbs: 14, fat: 3 },
  { key: "masala-chai", name: "Adrak Masala Chai", vegType: "veg", jainFriendly: true, spiceLevel: 1, allergens: ["dairy"], price: 59, prepMinutes: 8, rating: 4.7, kcal: 85, protein: 3, carbs: 12, fat: 3 },
] as const;

export async function GET() {
  try {
    const restaurants = await prisma.restaurant.findMany({
      select: { id: true, city: true, name: true },
      orderBy: { id: "asc" },
    });

    const byCity = new Map<string, { id: string; name: string }[]>();
    for (const r of restaurants) {
      const list = byCity.get(r.city) ?? [];
      list.push({ id: r.id, name: r.name });
      byCity.set(r.city, list);
    }

    let created = 0;
    const citiesSeeded: string[] = [];

    for (const [city, cityRestaurants] of byCity.entries()) {
      const target = cityRestaurants[0];
      if (!target) continue;

      const existing = await prisma.dish.findMany({
        where: { restaurant: { city } },
        select: { name: true },
      });
      const existingNames = new Set(existing.map((d) => d.name.toLowerCase()));

      for (const item of CATALOG) {
        if (existingNames.has(item.name.toLowerCase())) continue;
        const dishId = `DEXP_${target.id}_${item.key}`;
        await prisma.dish.upsert({
          where: { id: dishId },
          update: {},
          create: {
            id: dishId,
            restaurantId: target.id,
            name: item.name,
            vegType: item.vegType,
            jainFriendly: item.jainFriendly,
            spiceLevel: item.spiceLevel,
            allergens: [...item.allergens],
            allergensVerified: true,
            price: item.price,
            prepMinutes: item.prepMinutes,
            rating: item.rating,
            nutrition: {
              create: {
                caloriesKcal: item.kcal,
                proteinGrams: item.protein,
                carbohydrateGrams: item.carbs,
                fatGrams: item.fat,
                isVerified: true,
                verificationStatus: "VERIFIED",
                dataSource: "catalog-seed",
              },
            },
          },
        });
        created++;
      }
      citiesSeeded.push(city);
    }

    return NextResponse.json({
      ok: true,
      citiesSeeded,
      dishesAdded: created,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
