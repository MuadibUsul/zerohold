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
          slate: "#425466",
          muted: "#697386",
          canvas: "#F6F9FC",
          border: "#E3E8EE",
          cyan: "#00D4FF",
          emerald: "#09825D",
        },
      },
      boxShadow: {
        "stripe-checkout":
          "0 13px 27px -5px rgba(50, 50, 93, 0.10), 0 8px 16px -8px rgba(0, 0, 0, 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
