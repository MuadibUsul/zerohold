import { ImageResponse } from "next/og";

export const alt = "Zerohold — Non-custodial stablecoin payment infrastructure";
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
          background: "linear-gradient(135deg, #F6F9FC 0%, #E8EBFF 55%, #D9F4FF 100%)",
          color: "#0A2540",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="64" height="64" viewBox="0 0 48 48">
            <path d={MARK} fill="#0A2540" fillRule="evenodd" />
          </svg>
          <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: -1 }}>Zerohold</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 76, lineHeight: 1.05, letterSpacing: -2.5, fontWeight: 500 }}>
            Stablecoin payments,
          </div>
          <div style={{ fontSize: 76, lineHeight: 1.05, letterSpacing: -2.5, fontWeight: 500, color: "#635BFF" }}>
            without custody.
          </div>
          <div style={{ fontSize: 28, color: "#425466", marginTop: 12 }}>
            Funds settle straight to your wallet · 0.40% routing · Stripe-compatible API
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 22, color: "#697386" }}>zeroholdpay.com · Operated by Mosiken LLC</div>
      </div>
    ),
    size,
  );
}
