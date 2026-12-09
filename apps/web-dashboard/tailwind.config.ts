import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        zh: {
          obsidian: "#0A0F1C",
          obsidianLight: "#1E293B",
          slate: "#334155",
          muted: "#64748B",
          canvas: "#F8FAFC",
          border: "#E2E8F0",
          emerald: "#10B981",
          emeraldDark: "#059669",
          emeraldSoft: "#ECFDF5",
          cyan: "#06B6D4",
          teal: "#0E7490",
        },
      },
      boxShadow: {
        "zh-card":
          "0 12px 26px -6px rgba(10, 15, 28, 0.08), 0 6px 14px -6px rgba(10, 15, 28, 0.06)",
        "zh-elevated":
          "0 28px 56px -12px rgba(10, 15, 28, 0.18), 0 16px 32px -16px rgba(10, 15, 28, 0.12)",
        "zh-button":
          "0 6px 16px -2px rgba(16, 185, 129, 0.28), 0 2px 6px -1px rgba(10, 15, 28, 0.14)",
        "zh-glass":
          "inset 0 1px 1px 0 rgba(255, 255, 255, 0.92), 0 12px 26px -6px rgba(10, 15, 28, 0.07), 0 6px 14px -6px rgba(10, 15, 28, 0.05)",
        "zh-nav":
          "0 12px 30px -6px rgba(10, 15, 28, 0.10), inset 0 1px 0 0 rgba(255, 255, 255, 0.92)",
      },
    },
  },
  plugins: [],
};

export default config;
