import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "#eef5fd", 100: "#cce3fd", 500: "#257de0", 600: "#1b64be", 700: "#0e3d7e", 900: "#0a2a57" },
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "Roboto", "Arial", "sans-serif"] },
    },
  },
  plugins: [],
};
export default config;
