import {
  Connection,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const SOLANA_MAINNET_USDC_MINT = new PublicKey(
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
);
export const SOLANA_MAINNET_USDT_MINT = new PublicKey(
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
);
export const SOLANA_MAINNET_EURC_MINT = new PublicKey(
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
);

export const MAX_SOLANA_PROTOCOL_FEE_BPS = 100n; // 1.00% hard ceiling

/**
 * Generates an ephemeral read-only Reference Pubkey per order and immediately discards the secret key.
 * Enables O(1) lookup via connection.getSignaturesForAddress(referencePubkey) with zero custom Rust contract.
 */
export function generateSolanaReferencePubkey(): PublicKey {
  return Keypair.generate().publicKey;
}

/**
 * Builds a non-custodial Solana SPL VersionedTransaction:
 * - In SAAS_DIRECT mode (`feeRawAmount === 0n`), builds a 1-Leg Direct Atomic Transfer
 *   (`Buyer ATA -> Merchant ATA` + read-only `referencePubkey`) with zero protocol treasury
 *   address appearing anywhere in the transaction message.
 * - In PROTOCOL_SPLIT mode (`feeRawAmount > 0n`, capped at 100 bps / 1.00%), appends the
 *   second SPL TransferChecked leg to `platformFeeWallet`.
 */
export async function buildSolanaAtomicSplitTransaction(input: {
  connection?: Pick<Connection, "getLatestBlockhash">;
  recentBlockhash?: string;
  buyer: PublicKey;
  merchantWallet: PublicKey;
  platformFeeWallet?: PublicKey;
  mint: PublicKey;
  decimals: number;
  totalRawAmount: bigint;
  feeRawAmount: bigint;
  referencePubkey: PublicKey;
}): Promise<VersionedTransaction> {
  const merchantAmount = input.totalRawAmount - input.feeRawAmount;
  if (merchantAmount <= 0n || input.feeRawAmount < 0n) {
    throw new Error("Invalid transfer amounts");
  }
  if (input.feeRawAmount * 10_000n > input.totalRawAmount * MAX_SOLANA_PROTOCOL_FEE_BPS) {
    throw new Error("Fee exceeds protocol hard cap of 100 bps (1.00%)");
  }

  const buyerAta = getAssociatedTokenAddressSync(input.mint, input.buyer, true);
  const merchantAta = getAssociatedTokenAddressSync(input.mint, input.merchantWallet, true);

  // Leg 1: Transfer net amount (100% in SAAS_DIRECT mode) directly to merchant ATA + O(1) referencePubkey
  const payMerchantIx = createTransferCheckedInstruction(
    buyerAta,
    input.mint,
    merchantAta,
    input.buyer,
    merchantAmount,
    input.decimals,
  );
  payMerchantIx.keys.push({
    pubkey: input.referencePubkey,
    isSigner: false,
    isWritable: false,
  });

  const instructions = [payMerchantIx];

  // Leg 2 (PROTOCOL_SPLIT only): Atomic split of routing fee to committed fee wallet ATA
  if (input.feeRawAmount > 0n) {
    if (!input.platformFeeWallet) {
      throw new Error("platformFeeWallet is required when feeRawAmount > 0");
    }
    const feeAta = getAssociatedTokenAddressSync(input.mint, input.platformFeeWallet, true);
    instructions.push(
      createTransferCheckedInstruction(
        buyerAta,
        input.mint,
        feeAta,
        input.buyer,
        input.feeRawAmount,
        input.decimals,
      ),
    );
  }

  const blockhash =
    input.recentBlockhash ??
    (input.connection
      ? (await input.connection.getLatestBlockhash("confirmed")).blockhash
      : undefined);

  if (!blockhash) {
    throw new Error("Either connection or recentBlockhash is required");
  }

  const messageV0 = new TransactionMessage({
    payerKey: input.buyer,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();

  return new VersionedTransaction(messageV0);
}

export interface VerifiedSolanaReferencePayment {
  signature: string;
  slot: number;
  payerAddress: string;
  merchantReceivedRaw: bigint;
  platformFeeReceivedRaw: bigint;
  totalPaidRaw: bigint;
  /** True only when merchant net leg (and platform fee leg if expectedFeeRaw > 0) meet expected amounts. */
  fullSplitSatisfied: boolean;
}

/**
 * O(1) chain lookup using getSignaturesForAddress(referencePubkey, { commitment: "finalized" })
 * plus SPL postTokenBalances - preTokenBalances verification against official Mint whitelist.
 */
export async function findFinalizedSolanaReferencePayment(input: {
  connection: Pick<Connection, "getSignaturesForAddress" | "getTransaction">;
  referencePubkey: PublicKey;
  expectedMint: PublicKey;
  expectedMerchantWallet: PublicKey;
  expectedPlatformFeeWallet?: PublicKey;
  expectedTotalRaw?: bigint;
  expectedFeeRaw?: bigint;
}): Promise<VerifiedSolanaReferencePayment | null> {
  const sigs = await input.connection.getSignaturesForAddress(
    input.referencePubkey,
    { limit: 25 },
    "finalized",
  );

  const nonErrorSigs = sigs.filter((s) => s.err === null);
  if (nonErrorSigs.length === 0) return null;

  const mintBase58 = input.expectedMint.toBase58();
  const merchantBase58 = input.expectedMerchantWallet.toBase58();
  const feeBase58 = input.expectedPlatformFeeWallet?.toBase58() ?? null;

  const expectedFee = input.expectedFeeRaw ?? 0n;
  const expectedMerchantNet =
    input.expectedTotalRaw !== undefined
      ? input.expectedTotalRaw - expectedFee
      : 1n;
  const dustFloor =
    input.expectedTotalRaw !== undefined && expectedMerchantNet > 20n
      ? expectedMerchantNet / 20n
      : 1n;

  let bestPartial: VerifiedSolanaReferencePayment | null = null;

  for (const sigInfo of nonErrorSigs) {
    const tx = await input.connection.getTransaction(sigInfo.signature, {
      commitment: "finalized",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx || !tx.meta || tx.meta.err !== null) continue;

    const sumOwnerBalance = (
      balances: NonNullable<typeof tx.meta.postTokenBalances>,
      owner: string,
    ): bigint => {
      let acc = 0n;
      for (const b of balances) {
        if (b.mint === mintBase58 && b.owner === owner) {
          acc += BigInt(b.uiTokenAmount.amount);
        }
      }
      return acc;
    };

    const pre = tx.meta.preTokenBalances ?? [];
    const post = tx.meta.postTokenBalances ?? [];

    const merchantDelta =
      sumOwnerBalance(post, merchantBase58) - sumOwnerBalance(pre, merchantBase58);
    const feeDelta =
      feeBase58 !== null
        ? sumOwnerBalance(post, feeBase58) - sumOwnerBalance(pre, feeBase58)
        : 0n;

    if (merchantDelta < dustFloor) continue;

    const staticKeys = tx.transaction.message.getAccountKeys().staticAccountKeys;
    const payerAddress = staticKeys[0]?.toBase58() ?? "solana_unknown_payer";
    const safeFee = feeDelta > 0n ? feeDelta : 0n;
    const fullSplitSatisfied =
      merchantDelta >= expectedMerchantNet && safeFee >= expectedFee;

    const candidate: VerifiedSolanaReferencePayment = {
      signature: sigInfo.signature,
      slot: tx.slot,
      payerAddress,
      merchantReceivedRaw: merchantDelta,
      platformFeeReceivedRaw: safeFee,
      totalPaidRaw: merchantDelta + safeFee,
      fullSplitSatisfied,
    };

    if (fullSplitSatisfied) {
      return candidate;
    }
    if (!bestPartial || candidate.totalPaidRaw > bestPartial.totalPaidRaw) {
      bestPartial = candidate;
    }
  }

  return bestPartial;
}
