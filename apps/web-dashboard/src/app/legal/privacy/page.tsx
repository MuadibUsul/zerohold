import type { Metadata } from "next";
import Link from "next/link";
import { LegalHeader } from "@/components/LegalHeader";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${SITE.operator.legalName} collects, uses and protects personal data when you use ${SITE.name}'s non-custodial payment software.`,
  alternates: { canonical: "/legal/privacy" },
};

export default function PrivacyPage() {
  const { operator } = SITE;
  return (
    <div className="legal-prose">
      <LegalHeader
        title="Privacy Policy"
        summary={
          <>
            We collect only what we need to run a payment API: your account email and business name, your payout wallet
            addresses, payment records and basic security logs. We don&apos;t sell personal data, don&apos;t run ads, and
            don&apos;t use advertising or analytics cookies. Remember that blockchain transactions are public by design.
          </>
        }
      />

      <h2 id="who">1. Who we are</h2>
      <p>
        Zerohold is operated by {operator.legalName} ({operator.jurisdiction}). For data relating to merchant accounts and
        our website, we are the data controller. For personal data of a merchant&apos;s customers processed through
        checkout (for example, an optional customer email), the merchant is the controller and we process it on the
        merchant&apos;s behalf as a processor/service provider.
      </p>
      <p>
        Contact for privacy matters: <a href={`mailto:${operator.email}`}>{operator.email}</a>.
      </p>

      <h2 id="collect">2. Data we collect</h2>
      <table>
        <thead>
          <tr>
            <th>Category</th>
            <th>Examples</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Account data</td>
            <td>Email address, business or project name, account ID</td>
            <td>You, when you sign up</td>
          </tr>
          <tr>
            <td>Credentials &amp; security</td>
            <td>
              Hashed API keys (we store a SHA-256 hash, not the secret itself), encrypted TOTP secret, webhook URL and
              signing secret, wallet-change audit logs (including actor IP address), and sanctions-screening audit records
              (screened wallet address, source oracle/list, decision and timestamp)
            </td>
            <td>You and our systems</td>
          </tr>
          <tr>
            <td>Payout configuration</td>
            <td>Your merchant wallet addresses per network</td>
            <td>You</td>
          </tr>
          <tr>
            <td>Payment &amp; checkout data</td>
            <td>
              Checkout session details (amount, token, network, description, your client reference ID, optional customer
              email), payer wallet address, transaction hash and confirmation status
            </td>
            <td>You, your customers and public blockchains</td>
          </tr>
          <tr>
            <td>Technical data</td>
            <td>IP address, user agent, request timestamps and error logs</td>
            <td>Automatically, when you use the Services</td>
          </tr>
          <tr>
            <td>Communications</td>
            <td>Emails and support requests you send us</td>
            <td>You</td>
          </tr>
        </tbody>
      </table>
      <p>
        We do <strong>not</strong> collect or store wallet private keys or seed phrases, card numbers, or government ID
        documents.
      </p>

      <h2 id="use">3. How we use data and our legal bases</h2>
      <ul>
        <li>
          <strong>To provide the Services</strong> — create sessions, route and reconcile payments, deliver webhooks and
          show your dashboard (performance of a contract).
        </li>
        <li>
          <strong>To keep accounts and payments secure</strong> — authenticate API calls, require TOTP for wallet changes,
          send security notifications, detect abuse and fraud (legitimate interests; contract).
        </li>
        <li>
          <strong>To comply with law</strong> — sanctions screening of wallet addresses, record keeping, responding to
          lawful requests (legal obligation; legitimate interests).
        </li>
        <li>
          <strong>To communicate with you</strong> — service, billing and policy notices; support (contract; legitimate
          interests). We send marketing email only with your consent and you can unsubscribe at any time.
        </li>
        <li>
          <strong>To improve the Services</strong> — aggregated, de-identified operational metrics (legitimate interests).
        </li>
      </ul>

      <h2 id="blockchain">4. Public blockchain data</h2>
      <p>
        Payments settle on public blockchains. Wallet addresses, amounts and transaction hashes are permanently visible to
        anyone and cannot be altered or deleted by us or anyone else. Avoid associating personal information with on-chain
        transactions if you do not want it to be public.
      </p>

      <h2 id="sharing">5. How we share data</h2>
      <p>We do not sell or rent personal data, and we do not share it for cross-context behavioural advertising. We share it only with:</p>
      <ul>
        <li>
          <strong>Infrastructure providers</strong> — cloud hosting, database, email delivery and blockchain RPC node
          providers that process data on our instructions.
        </li>
        <li>
          <strong>Sanctions screening</strong> — wallet addresses are checked against public on-chain sanctions oracles
          (such as Chainalysis), which involves querying the address through blockchain RPC providers.
        </li>
        <li>
          <strong>The merchant</strong> — when you pay through checkout, the merchant receives the payment details and any
          information you provide.
        </li>
        <li>
          <strong>Authorities and advisers</strong> — where required by law, to protect rights and safety, or with
          professional advisers under confidentiality.
        </li>
        <li>
          <strong>Corporate transactions</strong> — a successor in a merger, acquisition or reorganization, subject to this
          policy.
        </li>
      </ul>

      <h2 id="retention">6. Retention</h2>
      <ul>
        <li>Account and payout data: for as long as your account is active, then up to 90 days after closure.</li>
        <li>
          Payment, ledger and security audit records: up to 7 years, to meet accounting, tax and compliance needs.
        </li>
        <li>Technical logs: typically up to 90 days.</li>
        <li>On-chain data: permanent on the blockchain and outside our control.</li>
      </ul>

      <h2 id="security">7. Security</h2>
      <p>
        We use encryption in transit (TLS), SHA-256 hashing of API secrets and console session tokens, AES-256-GCM
        encryption of TOTP and webhook secrets, HMAC-signed webhooks, access controls and audit logging. Console sessions
        are maintained exclusively via short-lived <code>HttpOnly; SameSite=Lax</code> cookies rather than storing API
        secret keys in browser local storage — see our <Link href="/legal/cookies">Cookie Policy</Link>.
      </p>

      <h2 id="transfers">8. International transfers</h2>
      <p>
        We are based in the United States and our providers may process data in the U.S. and other countries. Where
        required, we rely on appropriate safeguards such as the European Commission&apos;s Standard Contractual Clauses.
      </p>

      <h2 id="rights">9. Your rights</h2>
      <p>Depending on where you live, you may have the right to:</p>
      <ul>
        <li>access, correct or delete your personal data;</li>
        <li>receive a portable copy of your data;</li>
        <li>object to or restrict certain processing, and withdraw consent;</li>
        <li>
          for California residents (CCPA/CPRA): know what we collect, delete, correct, and opt out of &quot;sale&quot; or
          &quot;sharing&quot; — we do neither — and not be discriminated against for exercising your rights;
        </li>
        <li>lodge a complaint with your local data protection authority.</li>
      </ul>
      <p>
        Email <a href={`mailto:${operator.email}`}>{operator.email}</a> to exercise these rights. We will verify your
        request and respond within the time required by law (generally 30 days, or 45 days under the CCPA). If you are a
        merchant&apos;s customer, we may refer your request to that merchant as controller.
      </p>

      <h2 id="children">10. Children</h2>
      <p>The Services are not directed to children under 18, and we do not knowingly collect their personal data.</p>

      <h2 id="changes">11. Changes</h2>
      <p>
        We will post updates on this page and change the &quot;Last updated&quot; date. Material changes will be notified
        by email or in the console.
      </p>

      <h2 id="contact">12. Contact</h2>
      <p>
        {operator.legalName} · {operator.jurisdiction}
        <br />
        Email: <a href={`mailto:${operator.email}`}>{operator.email}</a>
      </p>
    </div>
  );
}
