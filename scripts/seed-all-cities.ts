import "dotenv/config";
import { prisma } from "../src/lib/db";
import { ensureAllDishesInEveryCityAndNutrition } from "../src/lib/city-dish-coverage";

async function main() {
  const summary = await ensureAllDishesInEveryCityAndNutrition();
  console.log("All-city dish coverage & nutrition backfill complete:");
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("City dish coverage seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
