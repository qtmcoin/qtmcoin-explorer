import { ImageResponse } from "next/og";

export const alt = "QTMCoin Explorer";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #060b18 0%, #0a1830 100%)",
          color: "#e6edf7",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ width: 28, height: 28, borderRadius: 14, background: "#00e5a0" }} />
          <div style={{ fontSize: 34, color: "#00e5a0", letterSpacing: 2 }}>QTMCOIN</div>
        </div>
        <div style={{ fontSize: 84, fontWeight: 700, marginTop: 28 }}>Block Explorer</div>
        <div style={{ fontSize: 34, color: "#8b98b0", marginTop: 20 }}>
          Post-quantum proof-of-work · hash-based SLH-DSA signatures
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 56 }}>
          {["Blocks", "Transactions", "Mining", "Accounts"].map((t) => (
            <div
              key={t}
              style={{
                fontSize: 26,
                padding: "10px 22px",
                borderRadius: 10,
                border: "1px solid #1a2540",
                color: "#00c8ff",
              }}
            >
              {t}
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}
