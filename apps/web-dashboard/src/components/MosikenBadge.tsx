/**
 * Mosiken LLC attribution badge — uses the official Mosiken mark from https://mosiken.org
 * (two open concentric arcs + magenta "signal" eye, ink #0A0F14 / signal #C4117C).
 */
export function MosikenMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#0A0F14"
      strokeWidth={2.2}
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5" />
      <path d="M12 7.5a4.5 4.5 0 1 1-4.5 4.5" />
      <circle cx="12" cy="12" r="1.7" fill="#C4117C" stroke="none" />
    </svg>
  );
}

export function MosikenBadge({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href="https://mosiken.org"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Mosiken LLC — official website"
      className={`inline-flex items-center transition-colors ${
        compact
          ? "gap-2 text-[11px] text-[#697386] hover:text-[#0A0F14]"
          : "gap-2.5 rounded-full bg-[#F6F9FC] border border-[#E3E8EE] px-3.5 py-1.5 shadow-[0_1px_2px_rgba(10,37,64,0.04)] hover:border-[#C9D2DC] hover:bg-white"
      }`}
    >
      <MosikenMark size={compact ? 15 : 17} />
      {compact ? (
        <span className="font-extrabold uppercase tracking-[0.07em] text-[#0A0F14]">Mosiken</span>
      ) : (
        <span className="flex items-center gap-2 text-[12.5px] leading-none">
          <span className="text-[#697386]">Operated by</span>
          <span className="font-extrabold uppercase tracking-[0.07em] text-[11.5px] text-[#0A0F14]">
            Mosiken LLC
          </span>
        </span>
      )}
    </a>
  );
}
