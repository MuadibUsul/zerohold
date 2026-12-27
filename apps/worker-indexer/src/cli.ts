import { arbitrum, base, bsc, polygon } from "viem/chains";
import type { Address } from "viem";
import { resolveFeeRoutingMode, sendOpsAlert } from "@zerohold/core-ledger";
import { createDbPool, runMigrations, seedSupportedTokens } from "@zerohold/db";
import { EvmChainIndexer } from "./evm-indexer.js";
import { SolanaReferenceIndexer } from "./solana-indexer.js";
import { WebhookDeliveryEngine } from "./webhook-worker.js";

const PLACEHOLDER_SOLANA_WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

async function startStandaloneWorker() {
  if (
    process.env.NODE_ENV === "production" &&
    resolveFeeRoutingMode() === "PROTOCOL_SPLIT" &&
    (!process.env.PLATFORM_SOLANA_FEE_WALLET ||
      process.env.PLATFORM_SOLANA_FEE_WALLET === PLACEHOLDER_SOLANA_WALLET)
  ) {
    throw new Error(
      "SECURITY FATAL (HIGH-03): PLATFORM_SOLANA_FEE_WALLET must be explicitly set when FEE_ROUTING_MODE=PROTOCOL_SPLIT in production.",
    );
  }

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

  // LOW-02: Active Polygon PoS (32 confirmations -> 64-block dynamic reorg window) & BNB Chain (15 confirmations -> 30-block window) indexers
  const polygonIndexer = new EvmChainIndexer(
    db,
    "polygon",
    polygon,
    [
      process.env.POLYGON_RPC_PRIMARY ?? "https://polygon-bor-rpc.publicnode.com",
      process.env.POLYGON_RPC_FALLBACK ?? "https://polygon.llamarpc.com",
    ],
    (process.env.POLYGON_ROUTER_ADDRESS ?? routerAddress) as Address,
    32n,
  );

  const bscIndexer = new EvmChainIndexer(
    db,
    "bsc",
    bsc,
    [
      process.env.BSC_RPC_PRIMARY ?? "https://bsc-rpc.publicnode.com",
      process.env.BSC_RPC_FALLBACK ?? "https://binance.llamarpc.com",
    ],
    (process.env.BSC_ROUTER_ADDRESS ?? routerAddress) as Address,
    15n,
  );

  const solanaIndexer = new SolanaReferenceIndexer(
    db,
    resolveFeeRoutingMode() === "PROTOCOL_SPLIT"
      ? (process.env.PLATFORM_SOLANA_FEE_WALLET ?? PLACEHOLDER_SOLANA_WALLET)
      : undefined,
  );

  const webhookEngine = new WebhookDeliveryEngine(db);

  console.log(
    "[zerohold/worker-indexer] Started multi-chain Reorg scanner (Base, Arbitrum, Polygon, BSC, Solana) & SSRF-guarded Webhook worker.",
  );

  const evmIndexers: Record<"base" | "arbitrum" | "polygon" | "bsc", EvmChainIndexer> = {
    base: baseIndexer,
    arbitrum: arbIndexer,
    polygon: polygonIndexer,
    bsc: bscIndexer,
  };
  const previouslyActiveChains = new Set<string>();

  const loop = async () => {
    try {
      await webhookEngine.processDueWebhooks();
      if (process.env.ENABLE_LIVE_MAINNET_POLLING === "true") {
        const activeRes = await db.query<{ chain: string }>(
          `SELECT DISTINCT locked_chain::text AS chain
           FROM checkout_sessions
           WHERE status IN ('OPEN', 'DETECTED', 'CONFIRMING')
             AND locked_chain IS NOT NULL
             AND expires_at > NOW() - INTERVAL '2 hours'`,
        );
        const activeChains = new Set(activeRes.rows.map((r) => r.chain));

        for (const chainKey of ["base", "arbitrum", "polygon", "bsc"] as const) {
          if (!activeChains.has(chainKey)) {
            previouslyActiveChains.delete(chainKey);
            continue;
          }
          if (!previouslyActiveChains.has(chainKey)) {
            // Fast-forward stale idle cursor so newly opened sessions scan from current tip without historical RPC burst
            await db.query(
              `DELETE FROM chain_cursors
               WHERE chain = $1::chain_id
                 AND updated_at < NOW() - INTERVAL '2 minutes'`,
              [chainKey],
            );
            previouslyActiveChains.add(chainKey);
          }
          await evmIndexers[chainKey].tick();
        }

        if (activeChains.has("solana")) {
          await solanaIndexer.tick();
        }
      }
    } catch (err) {
      console.error("[zerohold/worker-indexer] Tick error:", err);
      const errDetail = err instanceof Error ? err.message : String(err);
      sendOpsAlert({
        severity: "CRITICAL",
        category: "INDEXER_RPC_FAILURE",
        title: "Zerohold worker-indexer loop tick error",
        detail: errDetail,
      }).catch(() => {});
    }
  };

  setInterval(loop, 4_000);
  await loop();
}

startStandaloneWorker().catch((err) => {
  console.error(err);
  process.exit(1);
});
