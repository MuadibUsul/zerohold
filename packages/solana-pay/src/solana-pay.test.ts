import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import {
  buildSolanaAtomicSplitTransaction,
  findFinalizedSolanaReferencePayment,
  generateSolanaReferencePubkey,
  SOLANA_MAINNET_USDC_MINT,
} from "./index.js";

describe("@zerohold/solana-pay contractless atomic split & O(1) reference indexer", () => {
  it("builds a 2-leg VersionedTransaction v0 with read-only non-signer referencePubkey on leg 1", async () => {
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
      feeRawAmount: 596_000n,
      referencePubkey: reference,
    });

    expect(vtx.version).toBe(0);
    expect(vtx.message.compiledInstructions.length).toBe(2);

    const staticKeys = vtx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(staticKeys).toContain(reference.toBase58());

    const refIndex = staticKeys.indexOf(reference.toBase58());
    expect(vtx.message.isAccountSigner(refIndex)).toBe(false);
    expect(vtx.message.isAccountWritable(refIndex)).toBe(false);
  });

  it("verifies finalized Solana payment in O(1) via referencePubkey and token balance deltas", async () => {
    const buyer = Keypair.generate().publicKey;
    const merchant = Keypair.generate().publicKey;
    const feeWallet = Keypair.generate().publicKey;
    const reference = generateSolanaReferencePubkey();

    const verified = await findFinalizedSolanaReferencePayment({
      referencePubkey: reference,
      expectedMint: SOLANA_MAINNET_USDC_MINT,
      expectedMerchantWallet: merchant,
      expectedPlatformFeeWallet: feeWallet,
      connection: {
        getSignaturesForAddress: async () => [
          {
            signature: "5SolanaAtomicTxSigDemo11111111111111111111111111",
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
                {
                  accountIndex: 2,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: feeWallet.toBase58(),
                  uiTokenAmount: { amount: "0", decimals: 6, uiAmount: 0 },
                },
              ],
              postTokenBalances: [
                {
                  accountIndex: 1,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: merchant.toBase58(),
                  uiTokenAmount: { amount: "158404000", decimals: 6, uiAmount: 158.404 },
                },
                {
                  accountIndex: 2,
                  mint: SOLANA_MAINNET_USDC_MINT.toBase58(),
                  owner: feeWallet.toBase58(),
                  uiTokenAmount: { amount: "596000", decimals: 6, uiAmount: 0.596 },
                },
              ],
            },
          }) as never,
      },
    });

    expect(verified).not.toBeNull();
    expect(verified?.merchantReceivedRaw).toBe(148_404_000n);
    expect(verified?.platformFeeReceivedRaw).toBe(596_000n);
    expect(verified?.totalPaidRaw).toBe(149_000_000n);
    expect(verified?.payerAddress).toBe(buyer.toBase58());
  });
});
