/**
 * Reads the application source the way the browser would have met it: which
 * class names can reach the DOM, which are glued together at run time, and
 * which pairs on one element fight over the same property.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import postcss from "postcss";
import ts from "typescript";
import { root } from "./tailwind-build.mjs";

const require = createRequire(import.meta.url);
const selectorParser = require("postcss-selector-parser");

const SCRIPT = /\.(?:tsx?|jsx?|mjs)$/;
const relative = (file) => path.relative(root, file).replaceAll("\\", "/");

function walk(directory, test, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file, test, files);
    else if (test(entry.name)) files.push(file);
  }
  return files;
}

/** The files tailwind.config.js names, as two lists. */
export function sourceFiles() {
  const scripts = walk(path.join(root, "src"), (name) => SCRIPT.test(name));
  for (const name of fs.readdirSync(path.join(root, "functions")))
    if (name.endsWith(".mjs")) scripts.push(path.join(root, "functions", name));
  const markup = walk(path.join(root, "src"), (name) => name.endsWith(".html"));
  markup.push(path.join(root, "index.html"));
  return { scripts, markup };
}

const parse = (file) =>
  ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

/**
 * Every whitespace-separated word of every string in the source. A class name
 * written out in full anywhere in the code is one of these words.
 */
export function exactTokens({ scripts, markup }) {
  const tokens = new Set();
  const add = (text) => {
    for (const token of text.split(/\s+/)) if (token) tokens.add(token);
  };
  for (const file of scripts) {
    const visit = (node) => {
      if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) add(node.text);
      else if (ts.isTemplateExpression(node)) {
        add(node.head.text);
        for (const span of node.templateSpans) add(span.literal.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(file));
  }
  for (const file of markup)
    add(fs.readFileSync(file, "utf8").replace(/[<>="']/g, " "));
  return tokens;
}

/** "bg-", "grid-cols-", "hover:" … every way a known class name can begin. */
function utilityPrefixes(classNames) {
  const prefixes = new Set();
  for (const name of classNames) {
    const base = name.slice(name.lastIndexOf(":") + 1).replace(/^[!-]+/, "");
    for (let index = base.indexOf("-"); index > 0; index = base.indexOf("-", index + 1))
      prefixes.add(base.slice(0, index + 1));
  }
  return prefixes;
}

const VARIANTS = [
  "hover", "focus", "focus-visible", "focus-within", "active", "disabled",
  "group-hover", "group-focus", "peer-checked", "peer-focus", "first", "last",
  "odd", "even", "placeholder", "before", "after", "dark", "print",
  "sm", "md", "lg", "xl", "2xl", "motion-safe", "motion-reduce",
];

const ATTRIBUTES_THAT_ARE_NOT_CLASSES =
  /^(?:key|id|htmlFor|href|src|name|title|alt|role|d|points|transform|viewBox|clipPath|fill|stroke|mask|filter|aria-.+|data-.+)$/;

/**
 * Template strings and "+" joins that build a class name out of pieces, such
 * as `bg-${tone}-500`. The scanner cannot see the finished name, so each one
 * needs either a full-name lookup table in the code or a safelist entry.
 */
export function assembledClassNames({ scripts }, classNames) {
  const prefixes = utilityPrefixes(classNames);
  const variants = new Set(VARIANTS);
  for (const name of classNames)
    for (const part of name.split(":").slice(0, -1)) variants.add(part);
  const findings = [];
  const lastWord = (text) => text.match(/\S+$/)?.[0] ?? "";
  const firstWord = (text) => text.match(/^\S+/)?.[0] ?? "";
  const startsUtility = (word) => {
    const base = word.slice(word.lastIndexOf(":") + 1).replace(/^[!-]+/, "");
    if (word.endsWith(":")) return variants.has(word.slice(word.lastIndexOf(":", word.length - 2) + 1, -1));
    return base.endsWith("-") && prefixes.has(base);
  };
  const endsUtility = (word) =>
    /^-(?:\d|\[)/.test(word) &&
    [...classNames].some((name) => name.endsWith(word));
  for (const file of scripts) {
    const sourceFile = parse(file);
    const staticText = (node) =>
      ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ")
        : [node.left, node.right]
            .map((side) => (ts.isStringLiteralLike(side) ? side.text : ""))
            .join(" ");
    // A string is treated as a class list when it is used as one, is named
    // as one, or already carries a finished class name next to the pieces.
    const isClassList = (node) => {
      if (staticText(node).split(/\s+/).some((token) => classNames.has(token)))
        return true;
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isJsxAttribute(parent))
          return /class/i.test(parent.name.getText());
        const name =
          (ts.isVariableDeclaration(parent) ||
            ts.isPropertyAssignment(parent) ||
            ts.isFunctionDeclaration(parent)) &&
          parent.name?.getText();
        if (name && /class/i.test(name)) return true;
      }
      return false;
    };
    const report = (node) => {
      if (!isClassList(node)) return;
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (
          ts.isJsxAttribute(parent) &&
          ATTRIBUTES_THAT_ARE_NOT_CLASSES.test(parent.name.getText())
        )
          return;
        if (
          ts.isPropertyAssignment(parent) &&
          /^(?:key|id|label|message|title)$/.test(parent.name.getText())
        )
          return;
      }
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
      findings.push(
        `${relative(file)}:${line + 1}: ${node.getText().replace(/\s+/g, " ").slice(0, 160)}`,
      );
    };
    const visit = (node) => {
      if (ts.isTemplateExpression(node)) {
        let before = node.head.text;
        for (const span of node.templateSpans) {
          const after = span.literal.text;
          if (
            (before && !/\s$/.test(before) && startsUtility(lastWord(before))) ||
            (after && !/^\s/.test(after) && endsUtility(firstWord(after)))
          ) {
            report(node);
            break;
          }
          before = after;
        }
      } else if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken
      ) {
        const left = ts.isStringLiteralLike(node.left) ? node.left.text : "";
        const right = ts.isStringLiteralLike(node.right) ? node.right.text : "";
        if (
          (left && !/\s$/.test(left) && startsUtility(lastWord(left)) && !right) ||
          (right && !/^\s/.test(right) && endsUtility(firstWord(right)) && !left)
        )
          report(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return findings;
}

/**
 * Per class name: under which conditions (media query, :hover …) it sets
 * which properties, and where in the stylesheet. Two names with the same
 * conditions that give one property different values are rivals on any element
 * carrying both.
 */
export function rivalryTable(css) {
  const table = new Map();
  let position = 0;
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name))
      return;
    const names = new Set();
    let first;
    selectorParser((selectors) =>
      selectors.walkClasses((node) => {
        names.add(node.value);
        first ??= node;
      }),
    ).processSync(rule.selector);
    if (names.size !== 1) return;
    const [name] = names;
    const conditions = [];
    for (let node = rule.parent; node.type !== "root"; node = node.parent)
      conditions.unshift(`@${node.name} ${node.params}`);
    const placeholder = selectorParser((selectors) =>
      selectors.walkClasses((node) => {
        node.value = "_";
      }),
    ).processSync(rule.selector);
    // Property -> value, Tailwind's own variables included: shadow-sm and
    // shadow-none write the same box-shadow and differ only in --tw-shadow.
    const properties = new Map();
    rule.walkDecls((declaration) => {
      properties.set(
        declaration.prop,
        `${declaration.value}${declaration.important ? " !important" : ""}`,
      );
    });
    if (!table.has(name)) table.set(name, []);
    table.get(name).push({
      conditions: `${conditions.join("|")}|${placeholder}`,
      properties,
      position: position++,
    });
  });
  return table;
}

/**
 * Which of two class names wins when one element carries both, or null when
 * they never set the same property under the same conditions.
 */
export function rivalry(table, first, second) {
  if (first === second) return null;
  for (const a of table.get(first) ?? [])
    for (const b of table.get(second) ?? []) {
      if (a.conditions !== b.conditions) continue;
      // The same value from both is no contest, and "!" settles one outright.
      const shared = [...a.properties.keys()].filter(
        (name) =>
          b.properties.has(name) &&
          b.properties.get(name) !== a.properties.get(name) &&
          b.properties.get(name).endsWith("!important") ===
            a.properties.get(name).endsWith("!important"),
      );
      if (shared.length)
        return { shared, winner: a.position > b.position ? first : second };
    }
  return null;
}

let tieContext;
/**
 * True when Tailwind gives the two names the same sorting rank, so only the
 * alphabet decides their order in the stylesheet. Under the old CDN runtime
 * the order of such a pair was whichever name the page happened to show
 * first, so these are the pairs whose look could differ between visits.
 */
export function sameRank(first, second) {
  if (!tieContext) {
    const { createContext } = require("tailwindcss/lib/lib/setupContextUtils");
    const { generateRules } = require("tailwindcss/lib/lib/generateRules");
    const resolveConfig = require("tailwindcss/resolveConfig");
    const context = createContext(resolveConfig({ content: [] }));
    const ranks = new Map();
    tieContext = {
      context,
      ranksOf(name) {
        if (!ranks.has(name)) {
          let rules = [];
          try {
            rules = generateRules(new Set([name]), context);
          } catch {
            // Not a utility Tailwind recognises.
          }
          ranks.set(
            name,
            rules.map(([meta]) => meta),
          );
        }
        return ranks.get(name);
      },
    };
  }
  for (const a of tieContext.ranksOf(first))
    for (const b of tieContext.ranksOf(second))
      if (tieContext.context.offsets.compare(a, b) === 0n) return true;
  return false;
}

const isFunction = (node) =>
  ts.isFunctionDeclaration(node) ||
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node);
const isScope = (node) =>
  ts.isSourceFile(node) ||
  ts.isBlock(node) ||
  isFunction(node) ||
  ts.isCaseClause(node) ||
  ts.isDefaultClause(node) ||
  ts.isForStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isModuleBlock(node);
const scopeOf = (node) => {
  for (let parent = node.parent; parent; parent = parent.parent)
    if (isScope(parent)) return parent;
  return null;
};
const unwrap = (node) => {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isTypeAssertionExpression(node))
  )
    node = node.expression;
  return node;
};
const keyOf = (name) =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : null;
/** The name a function goes by: its own, or the constant it is stored in. */
const functionName = (node) => {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name))
      return parent.name.text;
    // React.memo(...), forwardRef(...)
    if (
      !ts.isCallExpression(parent) &&
      !ts.isParenthesizedExpression(parent) &&
      !ts.isAsExpression(parent)
    )
      break;
  }
  return null;
};
const functionOf = (declaration) => {
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer)
    return null;
  let value = unwrap(declaration.initializer);
  while (value && ts.isCallExpression(value) && value.arguments.length)
    value = unwrap(value.arguments[0]);
  return value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
    ? value
    : null;
};
const returnsOf = (node) => {
  if (!node.body) return [];
  if (!ts.isBlock(node.body)) return [node.body];
  const out = [];
  const visit = (child) => {
    if (isFunction(child)) return;
    if (ts.isReturnStatement(child) && child.expression) out.push(child.expression);
    ts.forEachChild(child, visit);
  };
  visit(node.body);
  return out;
};
/** "group-hover:" + "bg-white": a variant prefix and the utility behind it. */
const splitVariant = (name) => {
  let depth = 0;
  let cut = -1;
  for (let index = 0; index < name.length; index += 1) {
    if (name[index] === "[") depth += 1;
    else if (name[index] === "]") depth -= 1;
    else if (name[index] === ":" && depth === 0) cut = index;
  }
  return [name.slice(0, cut + 1), name.slice(cut + 1)];
};
const FOLLOW_LIMIT = 14;
const STRING_METHODS =
  /^(?:join|filter|trim|trimEnd|trimStart|concat|flat|slice|toString|map|replace)$/;

/**
 * Rival pairs of equal rank that the source can put on one element.
 *
 * A className expression is followed through everything that can feed it
 * text: constants (this file's or an imported one), template strings, "+",
 * conditions, joined arrays, helper functions and what they return, object
 * properties such as `tone.badgeClassName`, and props. A prop is matched
 * against what every caller passes for it, also when the component hands it
 * on to another component. Where the object behind a property cannot be
 * found, every value written anywhere for a property of that name stands in
 * for it. The two arms of one condition never meet and are not reported.
 *
 * Out of reach: class names that arrive from stored data or through a call
 * that cannot be opened. Those are left to the browser check.
 */
export function equalRankRivals({ scripts }, table) {
  const sources = new Map(scripts.map((file) => [file, parse(file)]));
  const scopes = new Map();
  const imports = new Map();
  const fileProperties = new Map();
  const allProperties = new Map();
  const assignments = new Map();
  const push = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  const moduleFile = (from, specifier) => {
    if (!specifier.startsWith(".")) return null;
    const base = path.resolve(path.dirname(from), specifier);
    return (
      [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.mjs`,
        `${base}.js`,
        path.join(base, "index.ts"),
        path.join(base, "index.tsx"),
      ].find((candidate) => sources.has(candidate)) ?? null
    );
  };

  // Pass 1: what every name in every file stands for.
  for (const [file, sourceFile] of sources) {
    const fileScopes = new Map();
    const fileImports = new Map();
    const properties = new Map();
    const assigned = new Map();
    scopes.set(file, fileScopes);
    imports.set(file, fileImports);
    fileProperties.set(file, properties);
    assignments.set(file, assigned);
    const declare = (scope, name, node) => {
      if (!fileScopes.has(scope)) fileScopes.set(scope, new Map());
      if (!fileScopes.get(scope).has(name)) fileScopes.get(scope).set(name, node);
    };
    const visit = (node) => {
      if (
        ts.isImportDeclaration(node) &&
        node.importClause &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const target = moduleFile(file, node.moduleSpecifier.text);
        const named = node.importClause.namedBindings;
        if (target && named && ts.isNamedImports(named))
          for (const element of named.elements)
            fileImports.set(element.name.text, {
              target,
              name: (element.propertyName ?? element.name).text,
            });
      } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
        declare(scopeOf(node), node.name.text, node);
      else if (ts.isFunctionDeclaration(node) && node.name)
        declare(scopeOf(node), node.name.text, node);
      else if (ts.isParameter(node) && ts.isIdentifier(node.name))
        declare(node.parent, node.name.text, node);
      else if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) {
        let owner = node.parent;
        while (owner && !ts.isParameter(owner) && !ts.isVariableDeclaration(owner))
          owner = owner.parent;
        if (owner)
          declare(
            ts.isParameter(owner) ? owner.parent : scopeOf(owner),
            node.name.text,
            node,
          );
      } else if (ts.isPropertyAssignment(node) && keyOf(node.name) !== null) {
        push(properties, keyOf(node.name), node.initializer);
        push(allProperties, keyOf(node.name), { file, node: node.initializer });
      } else if (
        ts.isBinaryExpression(node) &&
        ts.isIdentifier(node.left) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken)
      )
        push(assigned, node.left.text, node.right);
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  /** The declaration a name refers to at this place, here or imported. */
  const lookup = (file, node, name) => {
    const fileScopes = scopes.get(file);
    for (let parent = node.parent; parent; parent = parent.parent) {
      const declaration = fileScopes.get(parent)?.get(name);
      if (declaration) return { file, declaration };
    }
    const imported = imports.get(file).get(name);
    const declaration =
      imported &&
      scopes.get(imported.target).get(sources.get(imported.target))?.get(imported.name);
    return declaration ? { file: imported.target, declaration } : null;
  };
  const member = (object, key) => {
    for (const property of object.node.properties) {
      if (ts.isPropertyAssignment(property) && keyOf(property.name) === key)
        return { node: property.initializer, file: object.file };
      if (ts.isShorthandPropertyAssignment(property) && property.name.text === key)
        return { node: property.name, file: object.file };
    }
    return null;
  };
  /** The object literals an expression can stand for. */
  const objectsOf = (node, file, depth = 0) => {
    node = unwrap(node);
    if (!node || depth > FOLLOW_LIMIT) return [];
    const again = (next, inFile = file) => objectsOf(next, inFile, depth + 1);
    const membersOf = (objects, key) =>
      objects.flatMap((object) => {
        const found = member(object, key);
        return found ? again(found.node, found.file) : [];
      });
    if (ts.isObjectLiteralExpression(node)) return [{ node, file }];
    if (ts.isConditionalExpression(node))
      return [...again(node.whenTrue), ...again(node.whenFalse)];
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    )
      return [...again(node.left), ...again(node.right)];
    if (ts.isArrayLiteralExpression(node))
      return node.elements.flatMap((element) => again(element));
    if (ts.isIdentifier(node)) {
      const found = lookup(file, node, node.text);
      if (!found) return [];
      const { declaration } = found;
      if (ts.isVariableDeclaration(declaration) && declaration.initializer)
        return again(declaration.initializer, found.file);
      if (ts.isBindingElement(declaration)) {
        let owner = declaration.parent;
        while (owner && !ts.isVariableDeclaration(owner) && !ts.isParameter(owner))
          owner = owner.parent;
        if (owner && ts.isVariableDeclaration(owner) && owner.initializer)
          return membersOf(
            again(owner.initializer, found.file),
            (declaration.propertyName ?? declaration.name).getText(),
          );
      }
      return [];
    }
    if (ts.isPropertyAccessExpression(node))
      return membersOf(again(node.expression), node.name.text);
    if (ts.isElementAccessExpression(node)) {
      const key = unwrap(node.argumentExpression);
      const bases = again(node.expression);
      if (key && ts.isStringLiteralLike(key)) return membersOf(bases, key.text);
      // LIST[index], MAP[key]: any of them.
      return bases.flatMap((object) =>
        object.node.properties.flatMap((property) =>
          ts.isPropertyAssignment(property)
            ? again(property.initializer, object.file)
            : [],
        ),
      );
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      if (ts.isIdentifier(callee)) {
        const found = lookup(file, callee, callee.text);
        const called = found && functionOf(found.declaration);
        if (called)
          return returnsOf(called).flatMap((value) => again(value, found.file));
      }
      // LIST.find(...), LIST.at(...)
      if (
        ts.isPropertyAccessExpression(callee) &&
        /^(?:find|at)$/.test(callee.name.text)
      )
        return again(callee.expression);
    }
    return [];
  };
  // "group-hover:" and "peer-" utilities sit behind a second class in their
  // selector and are compared through the utility they wrap.
  const known = (name) =>
    table.has(name) ||
    (/(?:^|:)(?:group|peer)[-/]/.test(name) && table.has(splitVariant(name)[1]));
  // How many name-only guesses deep the current expression is. Two is the
  // limit: a property found by name may itself pass on one more.
  let guessDepth = 0;
  const GUESS_LIMIT = 2;
  /** Whether an expression can contribute a class name, guessing from `depth`. */
  const yieldsFrom = (depth) => {
    const answers = new WeakMap();
    return (value) => {
      if (!answers.has(value.node)) {
        answers.set(value.node, false);
        const before = guessDepth;
        guessDepth = depth;
        const out = [];
        gather(value.node, value.file, [], 0, out, new Set());
        guessDepth = before;
        answers.set(
          value.node,
          out.some((entry) => entry.token && known(entry.token)),
        );
      }
      return answers.get(value.node);
    };
  };
  const yieldsDirectly = yieldsFrom(GUESS_LIMIT);
  const yieldsThroughOneMore = yieldsFrom(GUESS_LIMIT - 1);
  let conditionCount = 0;
  /**
   * Every word the expression can contribute, each with the condition arms it
   * sits in, plus the props ("slots") whose value is supplied by a caller.
   */
  const gather = (node, file, arms, depth, out, stack) => {
    node = unwrap(node);
    if (!node || depth > FOLLOW_LIMIT || stack.has(node)) return;
    stack.add(node);
    const follow = (next, inFile = file, inArms = arms) =>
      gather(next, inFile, inArms, depth + 1, out, stack);
    const words = (text) => {
      for (const token of text.split(/\s+/)) if (token) out.push({ token, arms });
    };
    // Mutually exclusive alternatives.
    const either = (alternatives) => {
      if (alternatives.length === 1) return alternatives[0](arms);
      const id = ++conditionCount;
      alternatives.forEach((alternative, index) =>
        alternative([...arms, { id, arm: index }]),
      );
    };
    const eitherValue = (values) =>
      either(values.map((value) => (inArms) => follow(value.node, value.file, inArms)));
    const slot = (name, owner, initializer) => {
      const component = owner ? functionName(owner) : null;
      out.push({ slot: name, component, arms });
      if (!initializer) return;
      // A default value is used only when the caller passes nothing.
      const before = out.length;
      follow(initializer);
      for (const entry of out.slice(before))
        entry.defaultOf = `${component}.${name}`;
    };
    const anyPropertyNamed = (name) => {
      if (guessDepth >= GUESS_LIMIT) return;
      const classy = (list) =>
        list.filter(
          (value) =>
            yieldsDirectly(value) ||
            (guessDepth === 0 && yieldsThroughOneMore(value)),
        );
      let candidates = classy(
        (fileProperties.get(file).get(name) ?? []).map((node) => ({ node, file })),
      );
      if (!candidates.length) candidates = classy(allProperties.get(name) ?? []);
      if (!candidates.length) return;
      guessDepth += 1;
      eitherValue(candidates);
      guessDepth -= 1;
    };
    const owningFunction = (from) => {
      let owner = from.parent;
      while (owner && !isFunction(owner)) owner = owner.parent;
      return owner;
    };

    if (ts.isStringLiteralLike(node)) words(node.text);
    else if (ts.isTemplateExpression(node)) {
      words(node.head.text);
      for (const span of node.templateSpans) {
        follow(span.expression);
        words(span.literal.text);
      }
    } else if (ts.isJsxExpression(node)) follow(node.expression);
    else if (ts.isConditionalExpression(node))
      either([
        (inArms) => follow(node.whenTrue, file, inArms),
        (inArms) => follow(node.whenFalse, file, inArms),
      ]);
    else if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind;
      if (kind === ts.SyntaxKind.PlusToken) {
        follow(node.left);
        follow(node.right);
      } else if (kind === ts.SyntaxKind.AmpersandAmpersandToken) follow(node.right);
      else if (
        kind === ts.SyntaxKind.BarBarToken ||
        kind === ts.SyntaxKind.QuestionQuestionToken
      )
        either([
          (inArms) => follow(node.left, file, inArms),
          (inArms) => follow(node.right, file, inArms),
        ]);
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements)
        follow(ts.isSpreadElement(element) ? element.expression : element);
    } else if (ts.isObjectLiteralExpression(node)) {
      // classNames({ "a b": condition })
      for (const property of node.properties)
        if (ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.name))
          words(property.name.text);
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
      either(returnsOf(node).map((value) => (inArms) => follow(value, file, inArms)));
    else if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      if (
        ts.isPropertyAccessExpression(callee) &&
        STRING_METHODS.test(callee.name.text)
      ) {
        follow(callee.expression);
        if (/^(?:concat|map)$/.test(callee.name.text))
          for (const argument of node.arguments) follow(argument);
      } else {
        if (ts.isIdentifier(callee)) {
          const found = lookup(file, callee, callee.text);
          const called = found && functionOf(found.declaration);
          if (called)
            either(
              returnsOf(called).map(
                (value) => (inArms) => follow(value, found.file, inArms),
              ),
            );
        }
        // What goes in may come out as part of the result.
        for (const argument of node.arguments) follow(argument);
      }
    } else if (ts.isIdentifier(node)) {
      const found = node.text === "undefined" ? null : lookup(file, node, node.text);
      const declaration = found?.declaration;
      if (!declaration) {
        // Nothing to follow.
      } else if (ts.isVariableDeclaration(declaration)) {
        if (declaration.initializer) follow(declaration.initializer, found.file);
        if (
          !declaration.initializer ||
          declaration.parent.flags & ts.NodeFlags.Let
        )
          for (const value of assignments.get(found.file).get(node.text) ?? [])
            follow(value, found.file);
      } else if (ts.isParameter(declaration))
        slot(node.text, declaration.parent, declaration.initializer);
      else if (ts.isBindingElement(declaration)) {
        let owner = declaration.parent;
        while (owner && !ts.isVariableDeclaration(owner) && !ts.isParameter(owner))
          owner = owner.parent;
        const key = (declaration.propertyName ?? declaration.name).getText();
        const source = owner && unwrap(owner.initializer);
        if (owner && ts.isParameter(owner))
          slot(key, owner.parent, declaration.initializer);
        else if (source && ts.isIdentifier(source) && source.text === "props")
          slot(key, owningFunction(owner), declaration.initializer);
        else if (source) {
          const values = objectsOf(source, found.file)
            .map((object) => member(object, key))
            .filter(Boolean);
          if (values.length) eitherValue(values);
          else anyPropertyNamed(key);
        }
      }
    } else if (ts.isPropertyAccessExpression(node)) {
      const base = unwrap(node.expression);
      if (ts.isIdentifier(base) && base.text === "props")
        slot(node.name.text, owningFunction(node));
      else {
        const values = objectsOf(base, file)
          .map((object) => member(object, node.name.text))
          .filter(Boolean);
        if (values.length) eitherValue(values);
        else anyPropertyNamed(node.name.text);
      }
    } else if (ts.isElementAccessExpression(node)) {
      const key = unwrap(node.argumentExpression);
      const objects = objectsOf(node.expression, file);
      const values =
        key && ts.isStringLiteralLike(key)
          ? objects.map((object) => member(object, key.text)).filter(Boolean)
          : objects.flatMap((object) =>
              object.node.properties
                .filter(ts.isPropertyAssignment)
                .map((property) => ({ node: property.initializer, file: object.file })),
            );
      if (values.length) eitherValue(values);
    }
    stack.delete(node);
  };

  const neverTogether = (a, b) =>
    a.arms.some((x) => b.arms.some((y) => x.id === y.id && x.arm !== y.arm));
  const findings = new Map();
  const report = (file, line, a, b) => {
    let result = rivalry(table, a, b);
    if (result) {
      if (!sameRank(a, b)) return;
    } else {
      const [variantA, baseA] = splitVariant(a);
      const [variantB, baseB] = splitVariant(b);
      if ((table.has(a) && table.has(b)) || !variantA || variantA !== variantB)
        return;
      const inner = rivalry(table, baseA, baseB);
      if (!inner || !sameRank(baseA, baseB)) return;
      result = { shared: inner.shared, winner: variantA + inner.winner };
    }
    const pair = [a, b].sort().join(" ~ ");
    const key = `${file} ${pair}`;
    if (!findings.has(key))
      findings.set(key, {
        file,
        line,
        pair,
        winner: result.winner,
        shared: result.shared.join(","),
      });
  };

  // Pass 2: every className, and every prop that carries class names.
  const slots = new Map();
  const forwards = new Map();
  const calls = [];
  for (const [file, sourceFile] of sources) {
    if (!/\.[jt]sx$/.test(file)) continue;
    const visit = (node) => {
      if (ts.isJsxAttribute(node) && node.initializer) {
        const attribute = node.name.getText();
        const tag = node.parent.parent.tagName.getText();
        const all = [];
        gather(node.initializer, file, [], 0, all, new Set());
        const tokens = all.filter((entry) => entry.token && known(entry.token));
        const supplied = all.filter((entry) => entry.slot && entry.component);
        const line =
          sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const where = { file: relative(file), line };
        if (/^[A-Z]/.test(tag)) {
          const key = `${tag.split(".").pop()}.${attribute}`;
          if (tokens.length) calls.push({ key, tokens, ...where });
          for (const entry of supplied)
            push(forwards, `${entry.component}.${entry.slot}`, key);
        }
        if (attribute === "className") {
          for (const entry of supplied)
            push(slots, `${entry.component}.${entry.slot}`, { tokens, slot: entry });
          for (let i = 0; i < tokens.length; i += 1)
            for (let j = i + 1; j < tokens.length; j += 1)
              if (
                tokens[i].token !== tokens[j].token &&
                !neverTogether(tokens[i], tokens[j])
              )
                report(where.file, line, tokens[i].token, tokens[j].token);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  // A caller's classes meet the component's own, and those of every
  // component the prop is handed on to.
  for (const call of calls) {
    const reached = new Set([call.key]);
    for (const key of reached)
      for (const next of forwards.get(key) ?? []) reached.add(next);
    for (const key of reached)
      for (const own of slots.get(key) ?? [])
        for (const a of own.tokens) {
          if (neverTogether(a, own.slot) || a.defaultOf === key) continue;
          for (const b of call.tokens)
            if (a.token !== b.token) report(call.file, call.line, a.token, b.token);
        }
  }
  return [...findings.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
  );
}
