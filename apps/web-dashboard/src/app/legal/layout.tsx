import Link from "next/link";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { MosikenBadge } from "@/components/MosikenBadge";
import { LegalNav } from "@/components/LegalNav";
import { SITE } from "@/lib/site";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen zh-atmosphere-bg">
      <header className="px-4 sm:px-8 pt-5">
        <div className="max-w-[1100px] mx-auto rounded-full zh-frosted-glass-strong px-5 sm:px-7 py-3 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <ZeroholdRibbonLogo size={26} />
            <span className="font-medium tracking-[-0.03em] text-zh-obsidian text-[19px]">Zerohold</span>
          </Link>
          <Link href="/" className="text-[13.5px] text-zh-slate hover:text-zh-obsidian">
            ← Back to home
          </Link>
        </div>
      </header>

      <main className="px-4 sm:px-8 py-12">
        <div className="max-w-[1100px] mx-auto grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-8 items-start">
          <LegalNav />
          <article className="rounded-[28px] bg-white/88 backdrop-blur-xl border border-zh-border shadow-[0_20px_60px_rgba(10,15,28,0.07)] p-7 sm:p-12 min-w-0">
            {children}
          </article>
        </div>
      </main>

      <footer className="px-4 sm:px-8 pb-10">
        <div className="max-w-[1100px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-[13px] text-zh-muted">
          <span>
            © 2026 {SITE.operator.legalName}. Questions:{" "}
            <a href={`mailto:${SITE.operator.email}`} className="text-zh-obsidian hover:text-zh-emeraldDark">
              {SITE.operator.email}
            </a>
          </span>
          <MosikenBadge />
        </div>
      </footer>
    </div>
  );
}
