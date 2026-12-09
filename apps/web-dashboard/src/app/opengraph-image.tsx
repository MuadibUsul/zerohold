import { ImageResponse } from "next/og";

export const alt = "Zerohold — Non-Custodial Dual-Rail Web3 Payment Routing Infrastructure";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK =
  "M10.81 25.52L21.72 5.52A1 1 0 0 1 22.59 5L34.32 5A1 1 0 0 1 35.19 6.48L24.28 26.48A1 1 0 0 1 23.41 27L11.68 27A1 1 0 0 1 10.81 25.52Z" +
  "M12.81 41.52L23.72 21.52A1 1 0 0 1 24.59 21L36.32 21A1 1 0 0 1 37.19 22.48L26.28 42.48A1 1 0 0 1 25.41 43L13.68 43A1 1 0 0 1 12.81 41.52Z";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(135deg, #F8FAFC 0%, #ECFDF5 55%, #ECFEFF 100%)",
          color: "#0A0F1C",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="64" height="64" viewBox="0 0 48 48">
            <path d={MARK} fill="#0A0F1C" fillRule="evenodd" />
          </svg>
          <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: -1 }}>Zerohold</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 72, lineHeight: 1.05, letterSpacing: -2.4, fontWeight: 500 }}>
            Dual-rail Web3 routing,
          </div>
          <div style={{ fontSize: 72, lineHeight: 1.05, letterSpacing: -2.4, fontWeight: 500, color: "#059669" }}>
            without custody.
          </div>
          <div style={{ fontSize: 27, color: "#334155", marginTop: 12 }}>
            100% direct Payer → Merchant settlement · SAAS_DIRECT 0 bps · Native zh_ SDK
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 22, color: "#64748B" }}>zeroholdpay.com · Operated by Mosiken LLC</div>
      </div>
    ),
    size,
  );
}
