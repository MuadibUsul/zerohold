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
        },
      },
      boxShadow: {
        "zh-checkout":
          "0 12px 26px -6px rgba(10, 15, 28, 0.09), 0 6px 14px -6px rgba(10, 15, 28, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
