// 15-Line Express.js Zerohold HMAC-SHA256 Webhook Handler Template
import express from "express";
import Zerohold from "@zerohold/sdk";

const app = express();
const zerohold = new Zerohold(process.env.ZEROHOLD_SECRET_KEY!);

app.post("/webhooks/zerohold", express.text({ type: "application/json" }), (req, res) => {
  const sig = req.headers["zerohold-signature"] as string;
  const event = zerohold.webhooks.constructEvent(req.body, sig, process.env.ZEROHOLD_WEBHOOK_SECRET!);
  if (event.type === "checkout.session.completed") {
    console.log("Activate SaaS plan for order:", event.data.object.client_reference_id);
  }
  res.status(200).json({ received: true });
});
