import type { Metadata } from "next";
import Link from "next/link";
import { LegalHeader } from "@/components/LegalHeader";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Cookie Policy",
  description: `${SITE.name} uses no advertising or analytics cookies — only strictly necessary browser storage. Full list and how to control it.`,
  alternates: { canonical: "/legal/cookies" },
};

export default function CookiesPage() {
  return (
    <div className="legal-prose">
      <LegalHeader
        title="Cookie Policy"
        summary={
          <>
            We do <strong>not</strong> use advertising, tracking or analytics cookies, and we don&apos;t load third-party
            trackers. The site only uses a few strictly necessary browser-storage entries to keep you signed in to the
            merchant console and remember that you&apos;ve seen our cookie notice. Because these are essential, no consent
            is required — but you can clear them at any time.
          </>
        }
      />

      <h2 id="what">1. What cookies and similar technologies are</h2>
      <p>
        Cookies are small text files stored by your browser. &quot;Similar technologies&quot; include the browser&apos;s
        local storage and session storage. This policy covers all of them and applies to {SITE.url}, the merchant console
        and the Zerohold hosted checkout.
      </p>

      <h2 id="list">2. What we use</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Type</th>
            <th>Purpose</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>zerohold_merchant_id</code></td>
            <td>Local storage · strictly necessary</td>
            <td>Remembers which merchant account the console is showing.</td>
            <td>Until you switch accounts or clear site data</td>
          </tr>
          <tr>
            <td><code>zerohold_secret_key</code></td>
            <td>Local storage · strictly necessary</td>
            <td>
              Keeps your API secret key on your own device so the console can authenticate your requests. It is never sent
              to any third party.
            </td>
            <td>Until you switch accounts or clear site data</td>
          </tr>
          <tr>
            <td><code>zerohold_cookie_notice</code></td>
            <td>Local storage · strictly necessary</td>
            <td>Remembers that you dismissed the cookie notice.</td>
            <td>Until you clear site data</td>
          </tr>
        </tbody>
      </table>
      <p>
        We do not currently set any HTTP cookies. Our hosting provider may process technical data such as your IP address
        to deliver and protect the site, as described in our <Link href="/legal/privacy">Privacy Policy</Link>.
      </p>

      <h2 id="not-used">3. What we don&apos;t use</h2>
      <ul>
        <li>No advertising or retargeting cookies.</li>
        <li>No analytics cookies (for example, Google Analytics).</li>
        <li>No social-media pixels or embedded third-party trackers.</li>
        <li>No third-party web fonts that send your IP address to a font provider.</li>
      </ul>
      <p>
        If we ever introduce non-essential cookies, we will update this policy and ask for your consent before setting them
        where the law requires.
      </p>

      <h2 id="wallets">4. Wallets and blockchain</h2>
      <p>
        When you connect a crypto wallet during checkout, the wallet extension or app is provided by a third party and has
        its own privacy and storage practices. Transactions you sign are recorded publicly on the blockchain.
      </p>

      <h2 id="control">5. How to control storage</h2>
      <ul>
        <li>Rotate your API keys in the merchant console if you believe a stored key has been exposed.</li>
        <li>
          Clear &quot;site data&quot; or &quot;cookies and site data&quot; for this site in your browser settings to remove
          all entries listed above.
        </li>
        <li>Blocking local storage will prevent the merchant console from keeping you signed in.</li>
      </ul>

      <h2 id="contact">6. Contact</h2>
      <p>
        Questions: <a href={`mailto:${SITE.operator.email}`}>{SITE.operator.email}</a>
      </p>
    </div>
  );
}
