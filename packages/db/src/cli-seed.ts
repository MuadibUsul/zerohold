import { createDbPool, runMigrations, seedSupportedTokens, seedDemoMerchant } from "./index.js";

async function main() {
  const db = createDbPool();
  try {
    await runMigrations(db);
    await seedSupportedTokens(db);
    await seedDemoMerchant(db);
    console.log("[zerohold/db] Seeded official whitelisted tokens and Acme Cloud demo merchant.");
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
