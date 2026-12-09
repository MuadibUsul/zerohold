/**
 * Zerohold mark — "Monochrome Knockout Twin Slabs".
 * Two identical parallelogram slabs offset along the diagonal; their overlap is knocked out
 * (even-odd fill) into a thin rhombus, like a seal or banknote guilloche cut.
 * Single path, single color (Zerohold Obsidian #0A0F1C by default).
 */
export const ZEROHOLD_MARK_PATH =
  "M10.81 25.52L21.72 5.52A1 1 0 0 1 22.59 5L34.32 5A1 1 0 0 1 35.19 6.48L24.28 26.48A1 1 0 0 1 23.41 27L11.68 27A1 1 0 0 1 10.81 25.52Z" +
  "M12.81 41.52L23.72 21.52A1 1 0 0 1 24.59 21L36.32 21A1 1 0 0 1 37.19 22.48L26.28 42.48A1 1 0 0 1 25.41 43L13.68 43A1 1 0 0 1 12.81 41.52Z";

export function ZeroholdRibbonLogo({
  size = 32,
  watermark = false,
  color,
}: {
  size?: number;
  watermark?: boolean;
  color?: string;
}) {
  const fill = color ?? (watermark ? "rgba(255, 255, 255, 0.9)" : "#0A0F1C");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={watermark ? "select-none" : "shrink-0"}
    >
      <path d={ZEROHOLD_MARK_PATH} fill={fill} fillRule="evenodd" clipRule="evenodd" />
    </svg>
  );
}
