import { PrismaClient } from "@prisma/client";
import { runDatasetImport } from "./seed";

const prisma = new PrismaClient();

async function verify() {
  const first = await runDatasetImport();
  const second = await runDatasetImport();

  if (first.restaurants !== 120 || second.restaurants !== 120) {
    throw new Error(
      `Expected 120 restaurants after repeated imports, got ${first.restaurants} / ${second.restaurants}`
    );
  }
  if (first.dishes !== 3000 || second.dishes !== 3000) {
    throw new Error(
      `Expected 3000 dishes after repeated imports, got ${first.dishes} / ${second.dishes}`
    );
  }

  const [openRestaurants, closedRestaurants, r001Dishes, tables] =
    await Promise.all([
      prisma.restaurant.count({ where: { isOpen: true } }),
      prisma.restaurant.count({ where: { isOpen: false } }),
      prisma.dish.count({ where: { restaurantId: "R001" } }),
      prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name
      `,
    ]);

  console.log(
    JSON.stringify(
      {
        firstImport: first,
        secondImport: second,
        openRestaurants,
        closedRestaurants,
        r001Dishes,
        tables: tables.map((t) => t.table_name),
      },
      null,
      2
    )
  );
}

verify()
  .catch((err) => {
    console.error("DB verification failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
