import "dotenv/config";
import path from "node:path";
import { prisma } from "../src/lib/db";
import { runBulkNutritionEnrichment } from "../src/lib/nutrition-enrichment";

async function main() {
  const forceRefresh = process.argv.includes("--force");
  const reportPath = path.resolve(
    process.cwd(),
    "reports",
    "nutrition-enrichment-report.json"
  );

  const report = await runBulkNutritionEnrichment({
    batchSize: 200,
    forceRefreshEstimates: forceRefresh,
    reportPath,
  });

  console.log("Bulk Nutrition Enrichment Report:");
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error("Bulk nutrition enrichment failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
