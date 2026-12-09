import type { Metadata } from "next";
import Link from "next/link";
import { LegalHeader } from "@/components/LegalHeader";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms governing use of the ${SITE.name} non-custodial stablecoin payment software, API, hosted checkout and merchant console, operated by ${SITE.operator.legalName}.`,
  alternates: { canonical: "/legal/terms" },
};

export default function TermsPage() {
  const { operator } = SITE;
  return (
    <div className="legal-prose">
      <LegalHeader
        title="Terms of Service"
        summary={
          <>
            Zerohold is <strong>software, not a bank or custodian</strong>. Payments move directly from your customer&apos;s
            wallet to your wallet on public blockchains; we never hold your funds or private keys. Blockchain transactions
            are irreversible, so you are responsible for your wallet security, refunds, taxes and legal compliance. Disputes
            are resolved by individual arbitration under Wyoming law.
          </>
        }
      />

      <h2 id="agreement">1. Agreement to these Terms</h2>
      <p>
        These Terms of Service (&quot;Terms&quot;) form a binding agreement between you and {operator.legalName}, a limited
        liability company organized in {operator.jurisdiction} (&quot;Mosiken&quot;, &quot;we&quot;, &quot;us&quot;), which
        operates Zerohold. They govern your access to and use of the website at {SITE.url}, the merchant console, the
        Zerohold API and SDKs, the hosted checkout, smart-contract interfaces, webhooks and related documentation
        (together, the &quot;Services&quot;).
      </p>
      <p>
        By creating an account, generating API keys, integrating the Services or otherwise using them, you agree to these
        Terms, our <Link href="/legal/privacy">Privacy Policy</Link>, our <Link href="/legal/cookies">Cookie Policy</Link>{" "}
        and our <Link href="/legal/acceptable-use">Acceptable Use Policy</Link>. If you use the Services on behalf of a
        business, you represent that you are authorized to bind that business, and &quot;you&quot; refers to it. If you do
        not agree, do not use the Services.
      </p>

      <h2 id="eligibility">2. Eligibility</h2>
      <ul>
        <li>You must be at least 18 years old and able to form a binding contract.</li>
        <li>
          You may not use the Services if you are, or act on behalf of, a person on any sanctions list maintained by the U.S.
          Office of Foreign Assets Control (OFAC), the United Nations, the European Union or the United Kingdom, or if you
          are located in, organized in or ordinarily resident in a sanctioned or excluded jurisdiction (including KP, IR, CU,
          SY, RU, BY, Crimea/DNR/LNR, Mainland China, or the State of New York, enforced at the edge via <code>HTTP 451</code>).
        </li>
        <li>
          You are responsible for determining whether your use of the Services is lawful where you operate. The Services
          are not offered where their use would be prohibited.
        </li>
      </ul>

      <h2 id="nature">3. Nature of the Services — non-custodial software</h2>
      <p>Zerohold provides technology that lets merchants accept stablecoin payments. Specifically:</p>
      <ul>
        <li>
          <strong>No custody or independent control.</strong> Payments are executed by immutable smart contracts or native
          blockchain transactions that transfer funds directly from the payer&apos;s wallet to the merchant&apos;s designated
          wallet. Subscription contracts operate via permissionless open-keeper execution with zero administrative keys and
          unconditional on-chain subscriber revocation. Mosiken never takes possession of, controls or holds merchant or
          customer funds, and never stores wallet private keys or seed phrases.
        </li>
        <li>
          <strong>Not a financial institution.</strong> Mosiken is not a bank, money transmitter, payment processor of
          record, escrow agent, broker, exchange or investment adviser, and does not issue, redeem or guarantee any
          stablecoin or digital asset.
        </li>
        <li>
          <strong>Merchant of record.</strong> You, the merchant, are the seller of record for your products and services
          and the sole party responsible for your relationship with your customers.
        </li>
        <li>
          <strong>Third-party networks.</strong> Blockchains (including Base, Arbitrum, Polygon, BNB Chain and Solana),
          stablecoin issuers, wallets, RPC providers and centralized exchanges are operated by third parties that we do not
          control and for which we are not responsible.
        </li>
      </ul>

      <h2 id="account">4. Your account and API keys</h2>
      <ul>
        <li>Provide accurate account information (including a valid email address) and keep it up to date.</li>
        <li>
          Keep your secret API keys, webhook signing secrets and two-factor (TOTP) devices confidential. Anyone with your
          secret key can act on your account. Rotate keys immediately if you suspect compromise.
        </li>
        <li>
          Changes to payout wallet addresses require TOTP verification and trigger an email notification. You are solely
          responsible for the accuracy of the wallet addresses you configure; payments sent to an address you configured
          cannot be recovered by us.
        </li>
        <li>You are responsible for all activity under your account and credentials.</li>
      </ul>

      <h2 id="fees">5. Fees, credits and taxes</h2>
      <ul>
        <li>
          <strong>Fee routing modes.</strong> By default, the Services operate in <code>SAAS_DIRECT</code> mode with a
          0.00% (<code>0 bps</code>) on-chain routing fee, transferring 100% of payer funds directly to your wallet and
          monetized off-chain via flat SaaS plans or API metering. If you explicitly opt into <code>PROTOCOL_SPLIT</code>{" "}
          mode (for example, 0.40%), the agreed percentage and fee recipient are committed in the payer&apos;s signed
          transaction, and the immutable smart contract enforces a hard ceiling of 1.00% (<code>MAX_FEE_BPS = 100</code>).
        </li>
        <li>
          <strong>Prepaid credits.</strong> For payment methods where an atomic split is not possible (for example, direct
          transfers from centralized exchanges), fees are drawn from prepaid routing credits in your account. Promotional
          credits have no cash value. Purchased credits are non-refundable except where required by law or expressly
          stated at the time of purchase.
        </li>
        <li>
          <strong>Network fees.</strong> Blockchain gas or network fees are set by the networks, not by us, and are borne by
          the party submitting the transaction.
        </li>
        <li>
          <strong>Changes.</strong> We may change fees with at least 30 days&apos; notice by email or in the console. Fees
          for payments initiated before the effective date are not affected.
        </li>
        <li>
          <strong>Taxes.</strong> You are responsible for all taxes, duties and reporting obligations arising from your
          sales and your receipt of digital assets.
        </li>
      </ul>

      <h2 id="merchant-obligations">6. Merchant obligations</h2>
      <ul>
        <li>
          Clearly disclose to your customers your identity, prices, refund policy and that payment is made in stablecoins
          on a public blockchain.
        </li>
        <li>
          Handle all customer support, refunds and disputes. Refunds are initiated by you from your own wallet; there is no
          chargeback mechanism.
        </li>
        <li>
          Comply with all laws applicable to your business, including consumer protection, data protection, sanctions,
          anti-money-laundering, tax and licensing requirements.
        </li>
        <li>Comply with our <Link href="/legal/acceptable-use">Acceptable Use Policy</Link>.</li>
        <li>Verify webhook signatures and confirm payments on-chain before fulfilling high-value orders.</li>
      </ul>

      <h2 id="compliance">7. Sanctions screening, KYT quarantine and geo-fencing</h2>
      <p>
        The Services enforce <code>HTTP 451</code> Geo-IP exclusions at the edge and screen wallet addresses across merchant
        onboarding, checkout session creation, and on-chain settlement indexing against deterministic OFAC SDN sets, public
        Chainalysis on-chain sanctions oracles (including <code>0x3A91…739B</code> on Base and <code>0x40C5…C8fb</code> on
        other supported EVM chains), and optional KYT risk-score adapters. If a flagged wallet transfers funds directly
        on-chain bypassing the hosted interface, the indexer transitions the session to{" "}
        <code>COMPLIANCE_QUARANTINED</code>, suppresses <code>checkout.session.completed</code> webhook dispatch, and writes
        an immutable compliance audit log.
      </p>
      <p>
        Sanctions screening checks designated sanctions lists and prohibited mixer addresses only; it does{" "}
        <strong>not</strong> constitute behavioral transaction monitoring (KYT), customer due diligence, or legal
        compliance advice. It is provided as a risk-reduction tool only, does not make us responsible for your compliance,
        and is not guaranteed to detect every prohibited party or illicit fund source. We may cooperate with lawful
        requests from authorities.
      </p>

      <h2 id="risks">8. Blockchain and digital-asset risks</h2>
      <p>You acknowledge and accept that:</p>
      <ul>
        <li>Blockchain transactions are <strong>final and irreversible</strong>. Funds sent to a wrong address are lost.</li>
        <li>
          Stablecoins may lose their peg, be frozen or blacklisted by their issuers, or become subject to regulatory action.
        </li>
        <li>
          Networks may experience congestion, forks, chain reorganizations, outages, or changes in fees and confirmation
          times. Payment status shown by the Services depends on network finality and may change after a reorganization.
        </li>
        <li>
          Smart contracts, wallets and cryptography may contain vulnerabilities despite testing and review. Smart contracts
          are provided as-is and, once deployed, may not be modifiable.
        </li>
        <li>The legal and tax treatment of digital assets is uncertain and may change.</li>
      </ul>

      <h2 id="ip">9. Intellectual property and licence</h2>
      <p>
        Subject to these Terms, we grant you a limited, non-exclusive, non-transferable, revocable licence to use the
        Services and our SDKs to integrate payments into your products. We and our licensors retain all rights in the
        Services, including the Zerohold name and logo. You may not copy, resell, or reverse engineer the hosted Services,
        except to the extent open-source licences expressly permit, nor use our marks without permission. Feedback you
        give us may be used without obligation to you.
      </p>

      <h2 id="availability">10. Availability, changes and sandbox</h2>
      <p>
        We aim for high availability but do not guarantee that the Services will be uninterrupted or error-free. We may
        modify, suspend or discontinue features, with reasonable notice where practicable. Sandbox and test environments
        are provided for development only, may be reset at any time, and must not be used for real transactions.
      </p>

      <h2 id="suspension">11. Suspension and termination</h2>
      <p>
        You may stop using the Services and close your account at any time. We may suspend or terminate your access,
        revoke API keys, or refuse to route payments if we reasonably believe you have breached these Terms or the
        Acceptable Use Policy, if required by law, or to protect users or the Services. Because we are non-custodial,
        suspension never affects funds already settled in your wallet. Sections that by their nature should survive
        termination will survive.
      </p>

      <h2 id="disclaimers">12. Disclaimers</h2>
      <p className="caps">
        The Services are provided &quot;as is&quot; and &quot;as available&quot;. To the fullest extent permitted by law,
        Mosiken disclaims all warranties, express or implied, including merchantability, fitness for a particular purpose,
        title and non-infringement, and any warranty that the Services will be secure, accurate or free of errors or
        harmful components.
      </p>

      <h2 id="liability">13. Limitation of liability</h2>
      <p className="caps">
        To the fullest extent permitted by law, Mosiken and its members, officers, employees and contractors will not be
        liable for any indirect, incidental, special, consequential, exemplary or punitive damages, or for lost profits,
        revenues, data, goodwill or digital assets, arising from or relating to the Services. Mosiken&apos;s total
        liability for all claims relating to the Services will not exceed the greater of (a) the fees you paid to Mosiken
        in the twelve months before the event giving rise to the claim and (b) one hundred U.S. dollars (US$100).
      </p>
      <p>Some jurisdictions do not allow certain limitations, so some of the above may not apply to you.</p>

      <h2 id="indemnity">14. Indemnification</h2>
      <p>
        You will defend, indemnify and hold harmless Mosiken from and against any claims, losses, liabilities and expenses
        (including reasonable legal fees) arising from your products or services, your relationship with your customers,
        your breach of these Terms or of law, or your misuse of the Services.
      </p>

      <h2 id="disputes">15. Governing law and dispute resolution</h2>
      <p>
        These Terms are governed by the laws of the State of Wyoming, United States, without regard to its conflict-of-laws
        rules.
      </p>
      <p>
        <strong>Informal resolution.</strong> Before filing a claim, you agree to contact us at{" "}
        <a href={`mailto:${operator.email}`}>{operator.email}</a> and try to resolve the dispute informally for at least
        30 days.
      </p>
      <p>
        <strong>Binding arbitration.</strong> Any dispute arising out of or relating to these Terms or the Services that
        is not resolved informally will be resolved by final and binding arbitration administered by the American
        Arbitration Association under its applicable rules, before a single arbitrator. The seat of arbitration is
        Cheyenne, Wyoming, and hearings may be conducted remotely. Judgment on the award may be entered in any court of
        competent jurisdiction. Either party may bring an individual claim in small-claims court or seek injunctive relief
        for infringement of intellectual property.
      </p>
      <p className="caps">
        Class-action waiver: disputes will be resolved only on an individual basis, and not as a plaintiff or class member
        in any purported class, collective or representative proceeding.
      </p>

      <h2 id="general">16. General</h2>
      <ul>
        <li>
          We may update these Terms. Material changes will be notified at least 30 days in advance by email or in the
          console; continued use after the effective date constitutes acceptance.
        </li>
        <li>
          These Terms, together with the policies referenced above, are the entire agreement between you and us regarding
          the Services.
        </li>
        <li>If any provision is unenforceable, the remainder stays in effect.</li>
        <li>You may not assign these Terms without our consent; we may assign them in connection with a reorganization or sale.</li>
        <li>Our failure to enforce a provision is not a waiver.</li>
      </ul>

      <h2 id="contact">17. Contact</h2>
      <p>
        {operator.legalName} · {operator.jurisdiction}
        <br />
        Email: <a href={`mailto:${operator.email}`}>{operator.email}</a>
        <br />
        Website: <a href={operator.url}>{operator.url.replace("https://", "")}</a>
      </p>
    </div>
  );
}
