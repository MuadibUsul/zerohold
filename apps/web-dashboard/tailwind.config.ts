import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        stripe: {
          blurple: "#635BFF",
          blurpleDark: "#5851EA",
          ink: "#0A2540",
          inkLight: "#1A365D",
          slate: "#425466",
          muted: "#697386",
          canvas: "#F6F9FC",
          border: "#E3E8EE",
          cyan: "#00D4FF",
          emerald: "#09825D",
          emeraldBright: "#00D924",
          coral: "#FF7A59",
          violet: "#A960EE",
        },
      },
      boxShadow: {
        "stripe-card":
          "0 13px 27px -5px rgba(50, 50, 93, 0.10), 0 8px 16px -8px rgba(0, 0, 0, 0.10)",
        "stripe-elevated":
          "0 30px 60px -12px rgba(50, 50, 93, 0.18), 0 18px 36px -18px rgba(0, 0, 0, 0.16)",
        "stripe-button":
          "0 6px 16px -2px rgba(99, 91, 255, 0.38), 0 2px 6px -1px rgba(10, 37, 64, 0.12)",
        "lead-glass":
          "inset 0 1px 1px 0 rgba(255, 255, 255, 0.92), 0 13px 27px -5px rgba(50, 50, 93, 0.09), 0 8px 16px -8px rgba(10, 37, 64, 0.08)",
        "lead-nav":
          "0 13px 32px -6px rgba(50, 50, 93, 0.12), inset 0 1px 0 0 rgba(255, 255, 255, 0.9)",
      },
    },
  },
  plugins: [],
};

export default config;
