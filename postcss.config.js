/**
 * Tailwind runs at build time on one file only: src/assets/tailwind.css.
 * Every other stylesheet passes through untouched, exactly as before.
 *
 * The browser list is the one the Play CDN runtime (3.4.17) carried, so the
 * same vendor prefixes come out; the four older entries restore prefixes the
 * CDN's older browser data still produced (-webkit-appearance,
 * -webkit-text-decoration-*, -moz-fit-content).
 */
import path from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

export const TAILWIND_ENTRY = "src/assets/tailwind.css";

export const TAILWIND_BROWSERS = [
  "and_chr 114",
  "and_uc 15.5",
  "chrome 114",
  "chrome 113",
  "chrome 109",
  "edge 114",
  "firefox 114",
  "ios_saf 16.5",
  "ios_saf 16.4",
  "ios_saf 16.3",
  "ios_saf 16.1",
  "opera 99",
  "safari 16.5",
  "samsung 21",
  "safari 12",
  "ios_saf 12.0-12.1",
  "firefox 93",
  "chrome 83",
];

export function tailwindPlugins(tailwindConfig) {
  return [
    tailwindcss(tailwindConfig),
    autoprefixer({ remove: false, overrideBrowserslist: TAILWIND_BROWSERS }),
  ];
}

const tailwindEntryOnly = () => ({
  postcssPlugin: "westory-tailwind-entry-only",
  async Once(root, { result }) {
    const from = (result.opts.from || "").split("?")[0].replaceAll("\\", "/");
    if (!from.endsWith(`/${TAILWIND_ENTRY}`)) return;
    const processed = await postcss(tailwindPlugins()).process(root, {
      from: result.opts.from,
      to: result.opts.to,
      map: false,
    });
    // Tailwind reports the files it scanned here; Vite watches them in dev.
    result.messages.push(...processed.messages);
    if (processed.root !== root) {
      root.removeAll();
      root.append(processed.root.nodes);
    }
  },
});
tailwindEntryOnly.postcss = true;

export default { plugins: [tailwindEntryOnly()] };
