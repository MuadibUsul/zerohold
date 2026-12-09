import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zerohold Checkout — Non-Custodial Dual-Rail Web3 Payment",
  description: "Secure, non-custodial stablecoin checkout. Funds transfer directly to the merchant's wallet.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "strict-origin-when-cross-origin",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen zh-checkout-bg text-zh-obsidian antialiased">
        {children}
      </body>
    </html>
  );
}
