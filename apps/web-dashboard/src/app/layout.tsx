import type { Metadata, Viewport } from "next";
import "./globals.css";
import { CookieNotice } from "@/components/CookieNotice";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: SITE.title, template: `%s · ${SITE.name}` },
  description: SITE.shortDescription,
  applicationName: SITE.name,
  keywords: [...SITE.keywords],
  authors: [{ name: SITE.operator.legalName, url: SITE.operator.url }],
  creator: SITE.operator.legalName,
  publisher: SITE.operator.legalName,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.shortDescription,
    locale: SITE.locale,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE.title,
    description: SITE.shortDescription,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  category: "technology",
};

export const viewport: Viewport = {
  themeColor: "#F6F9FC",
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE.url}/#organization`,
      name: SITE.operator.legalName,
      url: SITE.operator.url,
      email: SITE.operator.email,
      address: { "@type": "PostalAddress", addressRegion: "WY", addressCountry: "US" },
      brand: { "@id": `${SITE.url}/#brand` },
    },
    {
      "@type": "Brand",
      "@id": `${SITE.url}/#brand`,
      name: SITE.name,
      url: SITE.url,
      logo: `${SITE.url}/icon.svg`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE.url}/#website`,
      url: SITE.url,
      name: SITE.name,
      description: SITE.shortDescription,
      publisher: { "@id": `${SITE.url}/#organization` },
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE.url}/#software`,
      name: SITE.name,
      url: SITE.url,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web",
      description: SITE.description,
      provider: { "@id": `${SITE.url}/#organization` },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "No setup or monthly fee. 0.40% routing fee per successful payment, hard-capped at 2.00% by the router contract.",
      },
      featureList: [
        "Non-custodial atomic on-chain fee split",
        "Stripe-compatible REST API and Node SDK",
        "HMAC-SHA256 signed webhooks",
        "Hosted checkout with EIP-2612 permit",
        "HTTP 402 (x402) micropayments for AI agents",
        "OFAC sanctions screening",
        "Base, Arbitrum, Polygon, BNB Chain and Solana",
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-stripe-ink antialiased selection:bg-stripe-blurple selection:text-white">
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
        <CookieNotice />
      </body>
    </html>
  );
}
