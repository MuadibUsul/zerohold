import { serve } from "@hono/node-server";
import { refreshLiveFxRates } from "@zerohold/core-ledger";
import {
  createDbPool,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import { WebhookDeliveryEngine } from "@zerohold/worker-indexer";
import {
  assertProductionGatewaySecrets,
  createApiApp,
  seedInitialDashboardTelemetry,
} from "./index.js";

async function main() {
  assertProductionGatewaySecrets();

  const port = Number(process.env.API_PORT ?? 4000);
  const db = createDbPool();

  await runMigrations(db);
  await seedSupportedTokens(db);

  // HIGH-03: Never seed hardcoded demo credentials or synthetic telemetry in production
  const enableDemoSandbox =
    process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_SANDBOX !== "false";
  if (enableDemoSandbox) {
    await seedDemoMerchant(db);
    await seedInitialDashboardTelemetry(db);
  }

  const app = createApiApp(db, { enableDemoSandbox });

  // Embedded background webhook retry loop in single-node dev mode
  const webhookEngine = new WebhookDeliveryEngine(db);
  setInterval(() => {
    webhookEngine.processDueWebhooks().catch(() => {});
  }, 10_000);

  if (process.env.FX_LIVE_ENABLED === "true") {
    setInterval(() => {
      refreshLiveFxRates().catch(() => {});
    }, 15 * 60_000);
  }

  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`[zerohold/api-gateway] Listening on http://localhost:${info.port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
