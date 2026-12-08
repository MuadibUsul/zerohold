import { FAQ, faqJsonLd } from "@/lib/faq";

export function HomeFaq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="max-w-[1320px] mx-auto px-6 sm:px-12 lg:px-16 py-24">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }}
      />
      <div className="max-w-[640px] mb-12">
        <p className="text-[14.5px] text-[#425466] mb-3">FAQ</p>
        <h2 id="faq-heading" className="text-[40px] sm:text-[56px] font-normal tracking-[-0.034em] leading-[1.08] text-[#0A2540]">
          Questions, <span className="lead-gradient-text">answered</span>
        </h2>
      </div>
      {/* Two independent columns so opening one answer never leaves a gap in the other column */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        {[FAQ.filter((_, i) => i % 2 === 0), FAQ.filter((_, i) => i % 2 === 1)].map((col, ci) => (
          <div key={ci} className="flex flex-col gap-4">
            {col.map(({ q, a }) => (
              <details
                key={q}
                className="group rounded-[24px] lead-frosted-glass px-7 py-5 transition hover:bg-white/75 open:bg-white/85"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-5 [&::-webkit-details-marker]:hidden">
                  <h3 className="text-[18px] font-normal tracking-[-0.015em] text-[#0A2540]">{q}</h3>
                  <span
                    aria-hidden="true"
                    className="shrink-0 grid place-items-center w-9 h-9 rounded-full bg-[#0A2540]/[0.06] text-[18px] text-[#0A2540] transition group-open:rotate-45 group-open:bg-[#635BFF] group-open:text-white"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#425466]">{a}</p>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
