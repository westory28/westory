/**
 * Build-time Tailwind. The site used the Play CDN runtime (3.4.17, default
 * configuration, no plugins); this file must keep producing the same rules.
 * Class names that are assembled at run time or stored in data cannot be
 * found by the scanner and belong in `safelist`.
 */
export default {
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx,js,jsx,mjs,html}",
    "./functions/*.mjs",
  ],
  safelist: [],
  theme: { extend: {} },
  plugins: [],
};
