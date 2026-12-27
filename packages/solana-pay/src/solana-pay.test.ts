import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  buildSolanaAtomicSplitTransaction,
  findFinalizedSolanaReferencePayment,
  generateSolanaReferencePubkey,
  SOLANA_MAINNET_EURC_MINT,
  SOLANA_MAINNET_USDC_MINT,
} from "./index.js";

describe("@zerohold/solana-pay contractless 1-leg direct & 2-leg split + O(1) reference indexer", () => {
  it("builds a 1-leg direct transfer in SAAS_DIRECT mode (feeRawAmount === 0n) with zero protocol treasury keys", async () => {
    const buyer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const unusedFeeWallet = Keypair.generate().publicKey;
    const unusedFeeAta = getAssociatedTokenAddressSync(SOLANA_MAINNET_USDC_MINT, unusedFeeWallet, true);
    const reference = generateSolanaReferencePubkey();
    const dummyBlockhash = Keypair.generate().publicKey.toBase58();

    const vtx = await buildSolanaAtomicSplitTransaction({
      recentBlockhash: dummyBlockhash,
      buyer,
      merchantWallet: merchant,
      mint: SOLANA_MAINNET_USDC_MINT,
      decimals: 6,
      totalRawAmount: 149_000_000n,
      feeRawAmount: 0n,
      referencePubkey: reference,
    });

    expect(vtx.version).toBe(0);
    expect(vtx.message.compiledInstructions.length).toBe(1);

    const staticKeys = vtx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(staticKeys).toContain(reference.toBase58());
    expect(staticKeys).not.toContain(unusedFeeWallet.toBase58());
    expect(staticKeys).not.toContain(unusedFeeAta.toBase58());

    const refIndex = staticKeys.indexOf(reference.toBase58());
    expect(vtx.message.isAccountSigner(refIndex)).toBe(false);
    expect(vtx.message.isAccountWritable(refIndex)).toBe(false);
  });

  it("builds a 2-leg VersionedTransaction v0 in PROTOCOL_SPLIT mode and enforces 100 bps (1.00%) cap", async () => {
    const buyer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const feeWallet = Keypair.generate().publicKey;
    const reference = generateSolanaReferencePubkey();
    const dummyBlockhash = Keypair.generate().publicKey.toBase58();

    const vtx = await buildSolanaAtomicSplitTransaction({
      recentBlockhash: dummyBlockhash,
      buyer,
      merchantWallet: merchant,
      platformFeeWallet: feeWallet,
      mint: SOLANA_MAINNET_USDC_MINT,
      decimals: 6,
      totalRawAmount: 149_000_000n,
      feeRawAmount: 596_000n, // 0.40%
      referencePubkey: reference,
    });

    expect(vtx.version).toBe(0);
    expect(vtx.message.compiledInstructions.length).toBe(2);

    // > 100 bps (e.g., 1.50%) MUST throw
    await expect(
      buildSolanaAtomicSplitTransaction({
        recentBlockhash: dummyBlockhash,
        buyer,
        merchantWallet: merchant,
        platformFeeWallet: feeWallet,
        mint: SOLANA_MAINNET_USDC_MINT,
        decimals: 6,
        totalRawAmount: 100_000_000n,
        feeRawAmount: 1_500_000n,
        referencePubkey: reference,
      }),
    ).rejects.toThrow("100 bps");
  });

  it("verifies finalized Solana payment in O(1) via referencePubkey across both 1-leg and 2-leg modes", async () => {
    const buyer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const reference = generateSolanaReferencePubkey();

    const verifiedDirect = await findFinalizedSolanaReferencePayment({
      referencePubkey: reference,
      expectedMint: SOLANA_MAINNET_USDC_MINT,
      expectedMerchantWallet: merchant,
      expectedTotalRaw: 149_000_000n,
      expectedFeeRaw: 0n,
      connection: {
        getSignaturesForAddress: async () => [
          {
            signature: "5SolanaDirectTxSigDemo11111111111111111111111111",
            slot: 312_000_001,
            err: null,
            memo: null,
          },
        ],
        getTransaction: async () =>
          ({
            slot: 312_000_001,
            transaction: {
              message: {
                getAccountKeys: () => ({ staticAccountKeys: [buyer] }),
              },
            },
            meta: {
              err: null,
              preTokenBalances: [
                {
                  accountIndex: 1,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: merchant.toBase58(),
                  uiTokenAmount: { amount: "10000000", decimals: 6, uiAmount: 10 },
                },
              ],
              postTokenBalances: [
                {
                  accountIndex: 1,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: merchant.toBase58(),
                  uiTokenAmount: { amount: "159000000", decimals: 6, uiAmount: 159 },
                },
              ],
            },
          }) as never,
      },
    });

    expect(verifiedDirect).not.toBeNull();
    expect(verifiedDirect?.merchantReceivedRaw).toBe(149_000_000n);
    expect(verifiedDirect?.platformFeeReceivedRaw).toBe(0n);
    expect(verifiedDirect?.fullSplitSatisfied).toBe(true);
    expect(verifiedDirect?.payerAddress).toBe(buyer.toBase58());
  });

  it("resists reference-key dust/memo poisoning DoS and rejects fee-stripped split bypass in PROTOCOL_SPLIT mode", async () => {
    const buyer = Keypair.generate().publicKey;
    const spammer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const feeWallet = Keypair.generate().publicKey;
    const reference = generateSolanaReferencePubkey();

    const verified = await findFinalizedSolanaReferencePayment({
      referencePubkey: reference,
      expectedMint: SOLANA_MAINNET_USDC_MINT,
      expectedMerchantWallet: merchant,
      expectedPlatformFeeWallet: feeWallet,
      expectedTotalRaw: 149_000_000n,
      expectedFeeRaw: 596_000n,
      connection: {
        getSignaturesForAddress: async () => [
          { signature: "5SpamDustTx111", slot: 312_000_010, err: null, memo: null },
          { signature: "5FeeStrippedTx222", slot: 312_000_009, err: null, memo: null },
        ],
        getTransaction: async (sig) => {
          if (sig === "5SpamDustTx111") {
            return {
              slot: 312_000_010,
              transaction: { message: { getAccountKeys: () => ({ staticAccountKeys: [spammer] }) } },
              meta: {
                err: null,
                preTokenBalances: [],
                postTokenBalances: [
                  {
                    accountIndex: 1,
                    mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                    owner: merchant.toBase58(),
                    uiTokenAmount: { amount: "1", decimals: 6, uiAmount: 0.000001 },
                  },
                ],
              },
            } as never;
          }
          return {
            slot: 312_000_009,
            transaction: { message: { getAccountKeys: () => ({ staticAccountKeys: [buyer] }) } },
            meta: {
              err: null,
              preTokenBalances: [],
              postTokenBalances: [
                {
                  accountIndex: 1,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: merchant.toBase58(),
                  uiTokenAmount: { amount: "149000000", decimals: 6, uiAmount: 149 },
                },
              ],
            },
          } as never;
        },
      },
    });

    expect(verified).not.toBeNull();
    expect(verified?.signature).toBe("5FeeStrippedTx222");
    expect(verified?.platformFeeReceivedRaw).toBe(0n);
    expect(verified?.fullSplitSatisfied).toBe(false);
  });

  it("supports official Circle EURC Mint on Solana with 1-leg direct 1:1 Euro settlement and O(1) reference verification", async () => {
    expect(SOLANA_MAINNET_EURC_MINT.toBase58()).toBe(
      "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
    );

    const buyer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const reference = generateSolanaReferencePubkey();
    const dummyBlockhash = Keypair.generate().publicKey.toBase58();

    const vtx = await buildSolanaAtomicSplitTransaction({
      recentBlockhash: dummyBlockhash,
      buyer,
      merchantWallet: merchant,
      mint: SOLANA_MAINNET_EURC_MINT,
      decimals: 6,
      totalRawAmount: 100_000_000n, // 100.00 EURC (1:1 EUR parity)
      feeRawAmount: 0n,
      referencePubkey: reference,
    });

    expect(vtx.version).toBe(0);
    expect(vtx.message.compiledInstructions.length).toBe(1);
    const staticKeys = vtx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(staticKeys).toContain(SOLANA_MAINNET_EURC_MINT.toBase58());
    expect(staticKeys).toContain(reference.toBase58());

    const verifiedEurc = await findFinalizedSolanaReferencePayment({
      referencePubkey: reference,
      expectedMint: SOLANA_MAINNET_EURC_MINT,
      expectedMerchantWallet: merchant,
      expectedTotalRaw: 100_000_000n,
      expectedFeeRaw: 0n,
      connection: {
        getSignaturesForAddress: async () => [
          {
            signature: "5SolanaEurcDirectTxSig111111111111111111111111111",
            slot: 312_000_100,
            err: null,
            memo: null,
          },
        ],
        getTransaction: async () =>
          ({
            slot: 312_000_100,
            transaction: {
              message: {
                getAccountKeys: () => ({ staticAccountKeys: [buyer] }),
              },
            },
            meta: {
              err: null,
              preTokenBalances: [],
              postTokenBalances: [
                {
                  accountIndex: 1,
                  mint: SOLANA_MAINNET_EURC_MINT.toBase58(),
                  owner: merchant.toBase58(),
                  uiTokenAmount: { amount: "100000000", decimals: 6, uiAmount: 100 },
                },
              ],
            },
          }) as never,
      },
    });

    expect(verifiedEurc?.fullSplitSatisfied).toBe(true);
    expect(verifiedEurc?.merchantReceivedRaw).toBe(100_000_000n);
    expect(verifiedEurc?.totalPaidRaw).toBe(100_000_000n);
  });
});
