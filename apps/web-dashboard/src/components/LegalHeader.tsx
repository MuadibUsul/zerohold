import { SITE } from "@/lib/site";

/** Shared header for every legal document (title, dates, plain-English summary). */
export function LegalHeader({ title, summary }: { title: string; summary: React.ReactNode }) {
  return (
    <header className="mb-10">
      <h1 className="text-[36px] sm:text-[44px] font-normal tracking-[-0.03em] leading-[1.1] text-zh-obsidian">{title}</h1>
      <p className="mt-3 text-[13px] text-zh-muted">
        Effective {SITE.legal.effectiveDate} · Last updated {SITE.legal.lastUpdated}
      </p>
      <div className="mt-6 rounded-2xl bg-zh-canvas border border-zh-border p-5 text-[14.5px] leading-[1.6] text-zh-slate">
        <div className="text-[12px] font-medium uppercase tracking-[0.08em] text-zh-emeraldDark mb-2">In short</div>
        {summary}
      </div>
    </header>
  );
}
