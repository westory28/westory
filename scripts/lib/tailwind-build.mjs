/**
 * The site's Tailwind stylesheet, produced exactly as the Vite build produces
 * it (same configuration, same vendor prefixes), for checks and fixtures.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import postcss from "postcss";

const require = createRequire(import.meta.url);
const selectorParser = require("postcss-selector-parser");

export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
export const TAILWIND_DIRECTIVES =
  "@tailwind base;@tailwind components;@tailwind utilities;";

const load = (file) => import(pathToFileURL(path.join(root, file)).href);

export async function loadTailwindConfig() {
  return (await load("tailwind.config.js")).default;
}

/**
 * `content` replaces the scanned files; `exactTokens` scans a list of class
 * names the way the Play CDN runtime did (whole tokens, nothing guessed).
 */
export async function buildTailwindCss({ exactTokens, safelist } = {}) {
  const { tailwindPlugins } = await load("postcss.config.js");
  const config = { ...(await loadTailwindConfig()) };
  if (exactTokens) {
    config.content = {
      files: [{ raw: [...exactTokens].join(" "), extension: "html" }],
      extract: { html: (text) => text.split(" ") },
    };
    config.safelist = safelist ?? [];
  } else {
    // The configuration names its files relative to the repository root.
    config.content = config.content.map((entry) =>
      typeof entry === "string"
        ? path.join(root, entry).replaceAll("\\", "/")
        : entry,
    );
  }
  const result = await postcss(tailwindPlugins(config)).process(
    TAILWIND_DIRECTIVES,
    { from: undefined },
  );
  return result.css;
}

/** Every class name that some rule of the stylesheet selects on. */
export function classNamesOf(css) {
  const names = new Set();
  const collect = selectorParser((selectors) =>
    selectors.walkClasses((node) => names.add(node.value)),
  );
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name))
      return;
    collect.processSync(rule.selector);
  });
  return names;
}

const normalizeSelector = (selector) =>
  selector
    .replace(/['"]/g, "")
    .split(",")
    .map((part) =>
      part
        .trim()
        .replace(/\s+/g, " ")
        .replace(/\s*([>+~])\s*/g, "$1"),
    )
    .sort()
    .join(",");
const normalizeValue = (value) =>
  value
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ",")
    .replace(/(^|[^\d])0\.(\d)/g, "$1.$2")
    .replace(/\s*\/\s*/g, "/")
    .replace(/"/g, "'")
    .trim();

/** One line per declaration, in stylesheet order, spelling differences removed. */
export function declarationsOf(css) {
  const lines = [];
  postcss.parse(css).walkDecls((declaration) => {
    const chain = [];
    for (
      let node = declaration.parent;
      node && node.type !== "root";
      node = node.parent
    ) {
      chain.unshift(
        node.type === "rule"
          ? normalizeSelector(node.selector)
          : `@${node.name} ${node.params.replace(/\s+/g, "")}`,
      );
    }
    lines.push(
      `${chain.join(" | ")} { ${declaration.prop}: ${normalizeValue(declaration.value)}${declaration.important ? " !important" : ""} }`,
    );
  });
  return lines;
}

/**
 * For fixture pages: a script that adds the stylesheet where the Play CDN
 * runtime used to add its own, at the end of <head> once the document is
 * parsed, so fixture stylesheets keep the cascade position they have on the
 * site (app stylesheet first, Tailwind after it).
 */
export function tailwindFixtureScript(css) {
  // No "<" in the text, so the script can also sit inline in a fixture page.
  const text = JSON.stringify(css).replaceAll("<", "\\u003c");
  return `(()=>{const css=${text};const add=()=>{const style=document.createElement("style");style.dataset.westoryTailwind="build";style.textContent=css;document.head.append(style)};document.readyState==="loading"?document.addEventListener("DOMContentLoaded",add,{once:true}):add()})();`;
}

let fixtureScript;
/** Cached per process: what fixtures serve in place of the old CDN runtime. */
export async function tailwindFixtureRuntime() {
  fixtureScript ??= buildTailwindCss().then(tailwindFixtureScript);
  return fixtureScript;
}
