import type { CreateCheckoutSessionParams } from "./index.js";

/**
 * Interoperability Notice:
 * Optional field-mapping adapter for developers migrating existing e-commerce line-item
 * structures into Zerohold's native `CreateCheckoutSessionParams` (`amount_usd` + `description`).
 * Zerohold is an independent non-custodial Web3 software provider and is unaffiliated with
 * any legacy card processor.
 */
export interface LegacyLineItemInput {
  price_data: {
    currency: "usd" | "usdc";
    product_data: { name: string; description?: string };
    /** Integer amount in minor currency cents (e.g. 14900 = "149.00") */
    unit_amount: number;
  };
  quantity?: number;
}

export interface LegacyCheckoutMigrationInput
  extends Omit<CreateCheckoutSessionParams, "amount_usd"> {
  amount_usd?: string | number;
  line_items: LegacyLineItemInput[];
}

export function fromLegacyLineItems(
  input: LegacyCheckoutMigrationInput,
): CreateCheckoutSessionParams {
  const { line_items, ...rest } = input;
  if (rest.amount_usd !== undefined) {
    return { ...rest, amount_usd: rest.amount_usd };
  }
  if (!Array.isArray(line_items) || line_items.length === 0) {
    throw new Error("fromLegacyLineItems requires at least one line item");
  }

  let totalCents = 0n;
  const names: string[] = [];
  for (const item of line_items) {
    const qty = BigInt(item.quantity ?? 1);
    const unit = BigInt(Math.round(item.price_data.unit_amount));
    if (qty <= 0n || unit <= 0n) {
      throw new Error("Line item quantity and unit_amount must be positive integers");
    }
    totalCents += unit * qty;
    names.push(item.price_data.product_data.name);
  }

  const whole = totalCents / 100n;
  const cents = (totalCents % 100n).toString().padStart(2, "0");
  return {
    ...rest,
    amount_usd: `${whole.toString()}.${cents}`,
    description: rest.description ?? names.join(", "),
  };
}
