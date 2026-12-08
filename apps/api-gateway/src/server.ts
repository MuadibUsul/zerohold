import { serve } from "@hono/node-server";
import {
  createDbPool,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import { WebhookDeliveryEngine } from "@zerohold/worker-indexer";
import { createApiApp, seedInitialDashboardTelemetry } from "./index.js";

async function main() {
  const port = Number(process.env.API_PORT ?? 4000);
  const db = createDbPool();

  await runMigrations(db);
  await seedSupportedTokens(db);
  await seedDemoMerchant(db);
  await seedInitialDashboardTelemetry(db);

  const app = createApiApp(db);

  // Embedded background webhook retry loop in single-node dev mode
  const webhookEngine = new WebhookDeliveryEngine(db);
  setInterval(() => {
    webhookEngine.processDueWebhooks().catch(() => {});
  }, 10_000);

  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`[zerohold/api-gateway] Listening on http://localhost:${info.port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
