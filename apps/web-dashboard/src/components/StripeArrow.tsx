export function StripeArrow({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`inline-block ml-1.5 w-2.5 h-2.5 overflow-visible ${className}`}
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      <g fillRule="evenodd">
        <path
          d="M0 5h7"
          className="stroke-current stroke-[1.8] opacity-0 group-hover:opacity-100 transition-opacity duration-150"
        />
        <path
          d="M1 1l4 4-4 4"
          fill="none"
          className="stroke-current stroke-[1.8] group-hover:translate-x-[3px] transition-transform duration-150"
        />
      </g>
    </svg>
  );
}
