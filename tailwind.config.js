/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./web/templates/**/*.html",
    "./web/*.py",
  ],
  theme: {
    extend: {
      colors: {
        brand: "#0d9488",
      },
    },
  },
  plugins: [],
};
