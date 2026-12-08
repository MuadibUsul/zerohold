// 15-Line Next.js App Router Checkout + Webhook Integration Template
import { NextResponse } from "next/server";
import Zerohold from "@zerohold/sdk";

const zerohold = new Zerohold(process.env.ZEROHOLD_SECRET_KEY!);

export async function POST(req: Request) {
  const { planId, userId } = await req.json();
  const session = await zerohold.checkout.sessions.create({
    amount_usd: planId === "scale" ? "599.00" : "149.00",
    client_reference_id: userId,
    success_url: `${process.env.APP_URL}/billing?status=paid`,
    cancel_url: `${process.env.APP_URL}/billing`,
  });
  return NextResponse.json({ checkoutUrl: session.url });
}
