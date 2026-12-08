import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zerohold Checkout — Non-Custodial Stablecoin Payment",
  description: "Secure, non-custodial stablecoin checkout. Funds settle directly to the merchant's wallet.",
  // Checkout sessions are private, per-customer pages and must never be indexed.
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "strict-origin-when-cross-origin",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen lead-checkout-bg text-[#0A2540] antialiased">
        {children}
      </body>
    </html>
  );
}
