import crypto from "node:crypto";
import { computeSessionBytes32 } from "@zerohold/core-ledger";
import { DEMO_MERCHANT_ID, type DbPoolLike } from "@zerohold/db";

/**
 * Seeds realistic initial ledger activity for Acme Cloud if no sessions exist yet,
 * so the Stripe-inspired Dashboard immediately displays live telemetry, multi-chain splits,
 * and delivered webhook events out of the box.
 */
export async function seedInitialDashboardTelemetry(db: DbPoolLike): Promise<void> {
  const countRes = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM checkout_sessions WHERE merchant_id = $1`,
    [DEMO_MERCHANT_ID],
  );
  if (Number(countRes.rows[0]?.cnt ?? "0") > 0) return;

  const sampleOrders = [
    {
      id: "cs_live_ap_scale_8821",
      ref: "ap_org_scale_01",
      email: "cto@hyperion-labs.ai",
      desc: "Acme Cloud Scale Plan (Annual API Cluster)",
      usdMicro: 599_000_000n,
      chain: "base",
      token: "USDC",
      rail: "ROUTER_CONTRACT",
      expectedRaw: "599000000",
      feeRaw: "2396000",
      txHash: "0x94c8f1e2a7b3d501928374655647382910abcdef94c8f1e2a7b3d50192837465",
      payer: "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
      recipient: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      hoursAgo: 46,
    },
    {
      id: "cs_live_ap_pro_8822",
      ref: "ap_ws_pro_19",
      email: "dev@mcp-tools.io",
      desc: "Acme Cloud Pro Plan (Monthly)",
      usdMicro: 149_000_000n,
      chain: "solana",
      token: "USDC",
      rail: "SOLANA_ATOMIC",
      expectedRaw: "149000000",
      feeRaw: "596000",
      txHash: "5wHu1qwD7q8K9xLmN3pQrStUvWxYz123456789ABCDEFGHJKLMNPQRSTUVWXYZ",
      payer: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
      recipient: "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
      hoursAgo: 28,
    },
    {
      id: "cs_live_ap_pro_8823",
      ref: "ap_ws_pro_42",
      email: "founder@synthflow.sh",
      desc: "Acme Cloud Pro Plan (Binance Direct Withdrawal)",
      usdMicro: 149_000_000n,
      chain: "base",
      token: "USDC",
      rail: "DIRECT_TRANSFER",
      expectedRaw: "149000100",
      feeRaw: "596000",
      txHash: "0x7b1d4e8f3a2c90123456789abcdef0123456789abcdef0123456789abcdef012",
      payer: "0x28c6c06298d514db089934071355e5743bf21d60",
      recipient: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      hoursAgo: 12,
    },
    {
      id: "cs_live_ap_scale_8824",
      ref: "ap_org_scale_08",
      email: "infra@veridian.cloud",
      desc: "Acme Cloud Scale Plan",
      usdMicro: 599_000_000n,
      chain: "arbitrum",
      token: "USDC",
      rail: "ROUTER_CONTRACT",
      expectedRaw: "599000000",
      feeRaw: "2396000",
      txHash: "0x4e9a2c1188ff7733221100998877665544332211aabbccddeeff001122334455",
      payer: "0x90f79bf6eb2c4f870365e785982e1f101e93b906",
      recipient: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      hoursAgo: 3,
    },
  ];

  for (const o of sampleOrders) {
    await db.query(
      `INSERT INTO checkout_sessions (
         id, session_bytes32, merchant_id, client_reference_id, customer_email, description,
         amount_usd_micro, locked_chain, locked_token, merchant_recipient_address, rail,
         base_raw_amount, expected_raw_amount, fee_raw_amount, paid_raw_amount,
         status, confirmations, required_confirmations, credit_deducted, webhook_enqueued,
         success_url, cancel_url, expires_at, grace_expires_at, paid_at, created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::bigint, $8::chain_id, $9, $10, $11::payment_rail,
         $12::numeric, $12::numeric, $13::numeric, $12::numeric,
         'PAID', 5, 3, $14, TRUE,
         'http://localhost:3000/demo/saas-billing?paid=1',
         'http://localhost:3000/demo/saas-billing',
         NOW() - ($15::text || ' hours')::interval + INTERVAL '30 minutes',
         NOW() - ($15::text || ' hours')::interval + INTERVAL '60 minutes',
         NOW() - ($15::text || ' hours')::interval,
         NOW() - ($15::text || ' hours')::interval - INTERVAL '2 minutes'
       ) ON CONFLICT (id) DO NOTHING`,
      [
        o.id,
        computeSessionBytes32(o.id),
        DEMO_MERCHANT_ID,
        o.ref,
        o.email,
        o.desc,
        o.usdMicro.toString(),
        o.chain,
        o.token,
        o.recipient,
        o.rail,
        o.expectedRaw,
        o.feeRaw,
        o.rail === "DIRECT_TRANSFER",
        String(o.hoursAgo),
      ],
    );

    const tokenAddr =
      o.chain === "solana"
        ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
        : o.chain === "arbitrum"
          ? "0xaf88d065e77c8cc2239327c5edb3a432268e5831"
          : "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

    await db.query(
      `INSERT INTO onchain_payments (
         id, session_id, chain, tx_hash, log_index, block_number, block_hash,
         payer_address, token_address, raw_amount, fee_settled_onchain, finalized_at
       ) VALUES (
         $1, $2, $3::chain_id, $4, 0, 24189012, '0xabc001',
         $5, $6, $7::numeric, $8, NOW() - ($9::text || ' hours')::interval
       ) ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
      [
        `${o.chain}:${o.txHash}:0`,
        o.id,
        o.chain,
        o.txHash,
        o.payer,
        tokenAddr,
        o.expectedRaw,
        o.rail !== "DIRECT_TRANSFER",
        String(o.hoursAgo),
      ],
    );

    const evtId = `evt_live_seed_${crypto.randomBytes(6).toString("hex")}`;
    await db.query(
      `INSERT INTO webhook_events (
         id, merchant_id, session_id, event_type, payload_json, signature_header,
         status, attempts, last_http_status, delivered_at, created_at
       ) VALUES (
         $1, $2, $3, 'checkout.session.completed', $4::jsonb, 't=1765200000,v1=9f8e7d6c5b4a3210fedcba9876543210abcdef0123456789abcdef0123456789',
         'DELIVERED', 1, 200, NOW() - ($5::text || ' hours')::interval, NOW() - ($5::text || ' hours')::interval
       )`,
      [
        evtId,
        DEMO_MERCHANT_ID,
        o.id,
        JSON.stringify({
          id: evtId,
          object: "event",
          api_version: "2026-12-01",
          type: "checkout.session.completed",
          data: {
            object: {
              id: o.id,
              client_reference_id: o.ref,
              amount_usd: (Number(o.usdMicro) / 1_000_000).toFixed(2),
              chain: o.chain,
              token: o.token,
              rail: o.rail,
              tx_hash: o.txHash,
            },
          },
        }),
        String(o.hoursAgo),
      ],
    );
  }

  // Deduct the seeded Rail B $0.596 fee from demo merchant Credit Tank so ledger matches 100%
  await db.query(
    `UPDATE merchants SET credit_balance_micro_usd = 4404000 WHERE id = $1 AND credit_balance_micro_usd = 5000000`,
    [DEMO_MERCHANT_ID],
  );
  await db.query(
    `INSERT INTO credit_ledger_entries (
       id, merchant_id, session_id, delta_micro_usd, balance_after, entry_type, note
     ) VALUES (
       'crd_seed_railb_8823', $1, 'cs_live_ap_pro_8823', -596000, 4404000,
       'RAIL_B_FEE_DEDUCTION', 'Rail B 0.4% routing fee for session cs_live_ap_pro_8823'
     ) ON CONFLICT (id) DO NOTHING`,
    [DEMO_MERCHANT_ID],
  );
}
