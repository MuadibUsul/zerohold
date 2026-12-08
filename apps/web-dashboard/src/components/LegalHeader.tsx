import { SITE } from "@/lib/site";

/** Shared header for every legal document (title, dates, plain-English summary). */
export function LegalHeader({ title, summary }: { title: string; summary: React.ReactNode }) {
  return (
    <header className="mb-10">
      <h1 className="text-[36px] sm:text-[44px] font-normal tracking-[-0.03em] leading-[1.1] text-[#0A2540]">{title}</h1>
      <p className="mt-3 text-[13px] text-[#697386]">
        Effective {SITE.legal.effectiveDate} · Last updated {SITE.legal.lastUpdated}
      </p>
      <div className="mt-6 rounded-2xl bg-[#F6F9FC] border border-[#E3E8EE] p-5 text-[14.5px] leading-[1.6] text-[#425466]">
        <div className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#635BFF] mb-2">In short</div>
        {summary}
      </div>
    </header>
  );
}
