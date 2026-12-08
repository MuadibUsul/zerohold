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

/**
 * Generates an ephemeral read-only Reference Pubkey per order and immediately discards the secret key.
 * Enables O(1) lookup via connection.getSignaturesForAddress(referencePubkey) with zero custom Rust contract.
 */
export function generateSolanaReferencePubkey(): PublicKey {
  return Keypair.generate().publicKey;
}

export async function buildSolanaAtomicSplitTransaction(input: {
  connection?: Pick<Connection, "getLatestBlockhash">;
  recentBlockhash?: string;
  buyer: PublicKey;
  merchantWallet: PublicKey;
  platformFeeWallet: PublicKey;
  mint: PublicKey;
  decimals: number;
  totalRawAmount: bigint;
  feeRawAmount: bigint;
  referencePubkey: PublicKey;
}): Promise<VersionedTransaction> {
  const merchantAmount = input.totalRawAmount - input.feeRawAmount;
  if (merchantAmount <= 0n || input.feeRawAmount < 0n) {
    throw new Error("Invalid split amounts");
  }
  if (input.feeRawAmount * 10_000n > input.totalRawAmount * 200n) {
    throw new Error("Fee exceeds protocol hard cap of 200 bps (2.00%)");
  }

  const buyerAta = getAssociatedTokenAddressSync(input.mint, input.buyer, true);
  const merchantAta = getAssociatedTokenAddressSync(input.mint, input.merchantWallet, true);
  const feeAta = getAssociatedTokenAddressSync(input.mint, input.platformFeeWallet, true);

  // Instruction 1: Transfer net amount to merchant ATA and mount referencePubkey for O(1) indexing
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

  // Instruction 2: Atomic split of routing fee to platform cold wallet ATA in the exact same transaction
  if (input.feeRawAmount > 0n) {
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
  expectedPlatformFeeWallet: PublicKey;
}): Promise<VerifiedSolanaReferencePayment | null> {
  const sigs = await input.connection.getSignaturesForAddress(
    input.referencePubkey,
    { limit: 5 },
    "finalized",
  );

  const validSig = sigs.find((s) => s.err === null);
  if (!validSig) return null;

  const tx = await input.connection.getTransaction(validSig.signature, {
    commitment: "finalized",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx || !tx.meta || tx.meta.err !== null) return null;

  const mintBase58 = input.expectedMint.toBase58();
  const merchantBase58 = input.expectedMerchantWallet.toBase58();
  const feeBase58 = input.expectedPlatformFeeWallet.toBase58();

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
  const feeDelta = sumOwnerBalance(post, feeBase58) - sumOwnerBalance(pre, feeBase58);

  if (merchantDelta <= 0n) return null;

  const staticKeys = tx.transaction.message.getAccountKeys().staticAccountKeys;
  const payerAddress = staticKeys[0]?.toBase58() ?? "solana_unknown_payer";

  return {
    signature: validSig.signature,
    slot: tx.slot,
    payerAddress,
    merchantReceivedRaw: merchantDelta,
    platformFeeReceivedRaw: feeDelta > 0n ? feeDelta : 0n,
    totalPaidRaw: merchantDelta + (feeDelta > 0n ? feeDelta : 0n),
  };
}
