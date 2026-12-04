/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: "#0F2A43",
        surface: "#EEF3F8",
        accent: "#F2A33A",
        brandBlue: "#1F6FB2",
      },
      fontFamily: {
        heading: ["Cambria", "Georgia", "serif"],
        body: ["Calibri", "Segoe UI", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 8px 24px -4px rgba(15, 42, 67, 0.08), 0 2px 6px -1px rgba(15, 42, 67, 0.04)",
      },
    },
  },
  plugins: [],
};

