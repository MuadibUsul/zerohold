"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const LEGAL_DOCS = [
  { href: "/legal/terms", label: "Terms of Service" },
  { href: "/legal/privacy", label: "Privacy Policy" },
  { href: "/legal/cookies", label: "Cookie Policy" },
  { href: "/legal/acceptable-use", label: "Acceptable Use Policy" },
] as const;

export function LegalNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Legal documents" className="lg:sticky lg:top-8 rounded-[22px] zh-frosted-glass p-3">
      <div className="px-3 pt-2 pb-3 text-[12px] font-medium uppercase tracking-[0.08em] text-zh-muted">Legal</div>
      <ul className="space-y-1">
        {LEGAL_DOCS.map((doc) => {
          const active = pathname === doc.href;
          return (
            <li key={doc.href}>
              <Link
                href={doc.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-full px-4 py-2 text-[14px] transition ${
                  active ? "bg-white text-zh-emeraldDark font-medium shadow-sm" : "text-zh-obsidian hover:bg-white/60"
                }`}
              >
                {doc.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
