/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: "#18181B",
        surface: "#F4F4F5",
        accent: "#F97316",
        brandBlue: "#2563EB",
      },
      fontFamily: {
        heading: ["Cambria", "Georgia", "serif"],
        body: ["Calibri", "Segoe UI", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 8px 24px -4px rgba(24, 24, 27, 0.08), 0 2px 6px -1px rgba(24, 24, 27, 0.04)",
      },
    },
  },
  plugins: [],
};

