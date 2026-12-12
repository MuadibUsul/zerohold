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
  alternates: {
    canonical: "/",
    types: { "text/plain": "/llms.txt" },
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.shortDescription,
    locale: SITE.locale,
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: SITE.title,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE.title,
    description: SITE.shortDescription,
    images: ["/opengraph-image"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  category: "technology",
};

export const viewport: Viewport = {
  themeColor: "#F8FAFC",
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
      softwareHelp: `${SITE.url}/docs`,
      description: SITE.description,
      provider: { "@id": `${SITE.url}/#organization` },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description:
          "Default SAAS_DIRECT mode carries 0.00% on-chain routing fee (100% direct Payer -> Merchant). Optional PROTOCOL_SPLIT mode is hard-capped at 1.00% in immutable contract bytecode.",
      },
      featureList: [
        "Non-custodial dual-rail Web3 payment routing",
        "Ergonomic REST API and Node SDK with native zh_ resource prefixes",
        "HMAC-SHA256 signed webhooks with quarantine suppression",
        "Hosted checkout with EIP-2612 permit and 4-decimal exchange fingerprints",
        "Permissionless open-keeper recurring subscription mandates",
        "HTTP 402 (x402) micropayments for AI agents",
        "Pluggable OFAC SDN, on-chain oracle, KYT risk screening, and HTTP 451 geo-fencing",
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-zh-obsidian antialiased selection:bg-zh-emerald selection:text-white">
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
