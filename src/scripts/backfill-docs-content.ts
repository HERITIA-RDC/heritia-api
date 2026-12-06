import "dotenv/config";
import { prisma, disconnectPrisma } from "../lib/prisma.js";
import { disconnectDocsDatabase } from "../lib/docs-database.js";
import { importLegacyContribution } from "../modules/content/docs-content.repository.js";

async function main(): Promise<void> {
  const records = await prisma.adminRecord.findMany({
    where: { domain: "contributions" },
    orderBy: { createdAt: "asc" },
  });
  let imported = 0;
  for (const record of records) {
    await importLegacyContribution(record);
    imported += 1;
  }
  console.log(`${imported} contribution(s) migrée(s) vers la base documentaire.`);
}

main()
  .catch((error: unknown) => {
    console.error("Échec de la migration des contributions", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([
      disconnectPrisma(),
      disconnectDocsDatabase(),
    ]);
  });
