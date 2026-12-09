import type { Metadata } from "next";
import Link from "next/link";
import { LegalHeader } from "@/components/LegalHeader";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Acceptable Use Policy",
  description: `Prohibited businesses and activities for merchants using ${SITE.name} stablecoin payment software.`,
  alternates: { canonical: "/legal/acceptable-use" },
};

export default function AcceptableUsePage() {
  return (
    <div className="legal-prose">
      <LegalHeader
        title="Acceptable Use Policy"
        summary={
          <>
            Zerohold is built for legitimate software, SaaS, digital goods and AI businesses. You may not use it for
            anything illegal, for sanctioned parties, for money laundering, fraud, or the high-risk categories listed below.
            Violations can lead to immediate suspension of API access.
          </>
        }
      />

      <p>
        This Acceptable Use Policy is part of our <Link href="/legal/terms">Terms of Service</Link>. It applies to every
        merchant and developer using the Services and to the goods and services they sell.
      </p>

      <h2 id="prohibited-activities">1. Prohibited activities</h2>
      <ul>
        <li>Any activity that violates applicable law or regulation, or infringes the rights of others.</li>
        <li>
          Transacting with, or on behalf of, sanctioned persons, or with persons in comprehensively sanctioned countries or
          regions, or attempting to evade sanctions screening.
        </li>
        <li>Money laundering, terrorist financing, structuring payments to avoid thresholds, or concealing the source of funds.</li>
        <li>Fraud, scams, phishing, pyramid or Ponzi schemes, or deceptive &quot;get-rich-quick&quot; offers.</li>
        <li>
          Operating as an unlicensed money transmitter, exchange, or payment facilitator — for example, using Zerohold to
          move funds on behalf of third parties rather than to sell your own goods or services.
        </li>
        <li>
          Interfering with the Services: probing, scanning or testing vulnerabilities without written authorization,
          overloading the API, circumventing rate limits or fee logic, or exploiting smart contracts.
        </li>
        <li>Sharing, selling or publishing API keys, or creating accounts to evade a suspension.</li>
      </ul>

      <h2 id="prohibited-businesses">2. Prohibited businesses and products</h2>
      <ul>
        <li>Illegal drugs, drug paraphernalia, and unlicensed pharmaceuticals or controlled substances.</li>
        <li>Weapons, ammunition, explosives and their components where prohibited by law.</li>
        <li>Child sexual abuse material or any content sexualizing minors; non-consensual intimate content.</li>
        <li>Unlicensed gambling, lotteries or betting.</li>
        <li>Darknet marketplaces, ransomware, extortion, or illicit cyber-services.</li>
        <li>Unregistered securities offerings, investment schemes promising returns, or unlicensed financial services.</li>
        <li>Mixers, tumblers or other services designed to obscure the origin of digital assets.</li>
        <li>Counterfeit or stolen goods, and products infringing intellectual property.</li>
        <li>Malware, spyware, stolen data or credentials, and hacking services.</li>
        <li>Content or services that promote violence, terrorism or hate against protected groups.</li>
        <li>Human trafficking, exploitation, or any other goods or services illegal in the merchant&apos;s or buyer&apos;s jurisdiction.</li>
      </ul>

      <h2 id="ai">3. AI agents and HTTP 402 payments</h2>
      <p>
        If you use the x402 / HTTP 402 micropayment features, you are responsible for the conduct of the agents and
        endpoints you deploy, including spending limits, and for ensuring that agents do not purchase prohibited goods or
        services.
      </p>

      <h2 id="enforcement">4. Enforcement</h2>
      <p>
        We may investigate suspected violations and may, without prior notice where necessary, suspend or revoke API keys,
        block routing for specific addresses, terminate accounts, and report activity to authorities. Because Zerohold is
        non-custodial, enforcement never involves seizing funds already settled to your wallet.
      </p>

      <h2 id="report">5. Reporting abuse</h2>
      <p>
        Report suspected misuse or security issues to{" "}
        <a href={`mailto:${SITE.operator.email}`}>{SITE.operator.email}</a>. Please include transaction hashes, merchant
        identifiers or URLs where possible.
      </p>
    </div>
  );
}
