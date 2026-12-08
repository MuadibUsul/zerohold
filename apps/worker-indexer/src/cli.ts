import { base, arbitrum } from "viem/chains";
import type { Address } from "viem";
import { createDbPool, runMigrations, seedSupportedTokens } from "@zerohold/db";
import { EvmChainIndexer } from "./evm-indexer.js";
import { SolanaReferenceIndexer } from "./solana-indexer.js";
import { WebhookDeliveryEngine } from "./webhook-worker.js";

async function startStandaloneWorker() {
  const db = createDbPool();
  await runMigrations(db);
  await seedSupportedTokens(db);

  const routerAddress = (process.env.BASE_ROUTER_ADDRESS ??
    "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address;

  const baseIndexer = new EvmChainIndexer(
    db,
    "base",
    base,
    [
      process.env.BASE_RPC_PRIMARY ?? "https://mainnet.base.org",
      process.env.BASE_RPC_FALLBACK ?? "https://base.llamarpc.com",
    ],
    routerAddress,
    3n,
  );

  const arbIndexer = new EvmChainIndexer(
    db,
    "arbitrum",
    arbitrum,
    [
      process.env.ARBITRUM_RPC_PRIMARY ?? "https://arb1.arbitrum.io/rpc",
      process.env.ARBITRUM_RPC_FALLBACK ?? "https://arbitrum.llamarpc.com",
    ],
    (process.env.ARBITRUM_ROUTER_ADDRESS ?? routerAddress) as Address,
    5n,
  );

  const solanaIndexer = new SolanaReferenceIndexer(
    db,
    process.env.PLATFORM_SOLANA_FEE_WALLET ?? "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
  );

  const webhookEngine = new WebhookDeliveryEngine(db);

  console.log("[zerohold/worker-indexer] Started multi-chain Reorg scanner & Webhook delivery worker.");

  const loop = async () => {
    try {
      await webhookEngine.processDueWebhooks();
      if (process.env.ENABLE_LIVE_MAINNET_POLLING === "true") {
        await baseIndexer.tick();
        await arbIndexer.tick();
        await solanaIndexer.tick();
      }
    } catch (err) {
      console.error("[zerohold/worker-indexer] Tick error:", err);
    }
  };

  setInterval(loop, 4_000);
  await loop();
}

startStandaloneWorker().catch((err) => {
  console.error(err);
  process.exit(1);
});
