import { createDbPool, runMigrations } from "./index.js";

async function main() {
  const db = createDbPool();
  try {
    const applied = await runMigrations(db);
    console.log(`[zerohold/db] Applied migrations: ${applied.join(", ")}`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
