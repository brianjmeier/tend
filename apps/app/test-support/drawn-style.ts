import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "tailwindcss";

export type Appearance = "light" | "dark";

export type DrawnEnv = {
  readonly appearance: Appearance;
  readonly touch: boolean;
  readonly containerWidth: number;
};

export const DESKTOP_LIGHT: DrawnEnv = {
  appearance: "light",
  touch: false,
  containerWidth: 1068,
};
export const DESKTOP_DARK: DrawnEnv = {
  appearance: "dark",
  touch: false,
  containerWidth: 1068,
};
export const PHONE_LIGHT: DrawnEnv = {
  appearance: "light",
  touch: true,
  containerWidth: 348,
};
export const PHONE_DARK: DrawnEnv = {
  appearance: "dark",
  touch: true,
  containerWidth: 348,
};
export const NARROW_LIGHT: DrawnEnv = {
  appearance: "light",
  touch: false,
  containerWidth: 328,
};

const APP_SRC = resolve(import.meta.dir, "../src");
const REPO_ROOT = resolve(import.meta.dir, "../../..");
const DESIGN_SHEET = readFileSync(
  resolve(APP_SRC, "design-system.css"),
  "utf8",
);

const compiler = await compile(DESIGN_SHEET, {
  base: APP_SRC,
  loadStylesheet: async (id, base) => {
    const path = id.startsWith("tailwindcss/")
      ? resolve(REPO_ROOT, "node_modules", id)
      : resolve(base, id);
    return {
      path,
      base: resolve(REPO_ROOT, "node_modules/tailwindcss"),
      content: readFileSync(path, "utf8"),
    };
  },
});

const tokensOf = (selector: string): ReadonlyMap<string, string> => {
  const start = DESIGN_SHEET.indexOf(`${selector} {`);
  const end = DESIGN_SHEET.indexOf("\n}", start);
  const entries = new Map<string, string>();
  for (const match of DESIGN_SHEET.slice(start, end).matchAll(
    /(--[a-z0-9-]+):\s*([^;]+);/g,
  )) {
    entries.set(match[1]!, match[2]!.trim());
  }
  return entries;
};

const LIGHT_TOKENS = tokensOf("@theme");
const DARK_TOKENS = new Map([
  ...LIGHT_TOKENS,
  ...tokensOf(':root[data-appearance="dark"]'),
]);

type CssRule = {
  readonly selector: string;
  readonly declarations: readonly (readonly [string, string])[];
  readonly containerMin: number | null;
  readonly containerMax: number | null;
};

const matchingBrace = (text: string, openAt: number): number => {
  let depth = 1;
  let at = openAt + 1;
  while (at < text.length && depth > 0) {
    if (text[at] === "{") depth += 1;
    else if (text[at] === "}") depth -= 1;
    at += 1;
  }
  return at - 1;
};

const unwrapSupports = (body: string): string => {
  let out = body;
  for (;;) {
    const match = /@supports\s*\([^)]*(?:\([^)]*\)[^)]*)*\)\s*\{/.exec(out);
    if (match === null) break;
    const brace = out.indexOf("{", match.index);
    const end = matchingBrace(out, brace);
    out =
      out.slice(0, match.index) +
      out.slice(brace + 1, end) +
      out.slice(end + 1);
  }
  return out;
};

const parseDeclarations = (
  body: string,
): readonly (readonly [string, string])[] =>
  unwrapSupports(body)
    .split(";")
    .map((line) => line.trim())
    .filter(
      (line) => line.length > 0 && line.includes(":") && !line.startsWith("@"),
    )
    .map((line) => {
      const cut = line.indexOf(":");
      return [line.slice(0, cut).trim(), line.slice(cut + 1).trim()] as const;
    });

const parseRules = (
  css: string,
  containerMin: number | null,
  containerMax: number | null,
): readonly CssRule[] => {
  const rules: CssRule[] = [];
  let at = 0;
  while (at < css.length) {
    while (at < css.length && /\s/.test(css[at]!)) at += 1;
    if (at >= css.length) break;
    if (css.startsWith("/*", at)) {
      const close = css.indexOf("*/", at + 2);
      at = close < 0 ? css.length : close + 2;
    } else {
      const brace = css.indexOf("{", at);
      const semi = css.indexOf(";", at);
      if (semi >= 0 && (brace < 0 || semi < brace)) {
        at = semi + 1;
      } else if (brace < 0) {
        break;
      } else {
        const header = css.slice(at, brace).trim();
        const end = matchingBrace(css, brace);
        const inner = css.slice(brace + 1, end);
        at = end + 1;
        if (header.startsWith("@layer ")) {
          rules.push(...parseRules(inner, containerMin, containerMax));
        } else if (header.startsWith("@container")) {
          const minMatch = header.match(/width\s*>=\s*(\d+(?:\.\d+)?)px/);
          const maxMatch = header.match(/width\s*<\s*(\d+(?:\.\d+)?)px/);
          rules.push(
            ...parseRules(
              inner,
              minMatch ? Number(minMatch[1]) : containerMin,
              maxMatch ? Number(maxMatch[1]) : containerMax,
            ),
          );
        } else if (header.startsWith("@supports")) {
          rules.push(...parseRules(inner, containerMin, containerMax));
        } else if (!header.startsWith("@")) {
          const declarations = parseDeclarations(inner);
          if (declarations.length > 0) {
            for (const selector of header.split(/(?<!\\),(?![^(]*\))/)) {
              rules.push({
                selector: selector.trim(),
                declarations,
                containerMin,
                containerMax,
              });
            }
          }
        }
      }
    }
  }
  return rules;
};

const unescapeClass = (raw: string): string => raw.replaceAll(/\\(.)/g, "$1");

const classNameFromSelector = (part: string): string | null => {
  if (!part.startsWith(".")) return null;
  const match = part.match(/^\.((?:\\.|[^.:\s\[>+~])+)/);
  return match === null ? null : unescapeClass(match[1]!);
};

const matchesSimple = (
  element: Element,
  simple: string,
  env: DrawnEnv,
): boolean => {
  const withoutPseudo = simple
    .replaceAll(/:is\(:root\[data-phone\] \*, :root\[data-tablet\] \*\)/g, "")
    .replaceAll(/:is\(:root\[data-appearance="dark"\] \*\)/g, "")
    .replaceAll(/:is\(:root\[data-phone\] \*\)/g, "");
  if (
    simple.includes(":is(:root[data-tablet] *)") &&
    (!env.touch || env.containerWidth <= 720)
  )
    return false;
  const needsTouch = simple.includes("data-phone");
  if (
    simple.includes("[data-keyboard]") &&
    !element.ownerDocument.documentElement.hasAttribute("data-keyboard")
  )
    return false;
  const needsDark = simple.includes('data-appearance="dark"');
  if (needsTouch && !env.touch) return false;
  if (needsDark && env.appearance !== "dark") return false;
  if (
    withoutPseudo.includes(":hover") ||
    withoutPseudo.includes(":focus") ||
    withoutPseudo.includes(":active") ||
    withoutPseudo.includes(":disabled") ||
    withoutPseudo.includes(":enabled")
  )
    return false;
  const ofParent = withoutPseudo.match(/^:is\((\.\S+) > \*\)$/);
  if (ofParent !== null) {
    const parentClass = classNameFromSelector(ofParent[1]!);
    return (
      parentClass !== null &&
      element.parentElement?.classList.contains(parentClass) === true
    );
  }
  const isTag = withoutPseudo.match(/^:is\(([^)]+)\)$/);
  if (isTag !== null) {
    return isTag[1]!
      .split(",")
      .some(
        (tag) => element.tagName.toLowerCase() === tag.trim().toLowerCase(),
      );
  }
  const cls = classNameFromSelector(withoutPseudo);
  if (cls !== null) return element.classList.contains(cls);
  if (/^[a-z0-9-]+$/i.test(withoutPseudo))
    return element.tagName.toLowerCase() === withoutPseudo.toLowerCase();
  return false;
};

const matchesSelector = (
  element: Element,
  selector: string,
  env: DrawnEnv,
): boolean => {
  const parts = selector
    .replaceAll(/:is\(([^)]+)\)/g, (whole) => whole.replaceAll(" ", "\u0000"))
    .trim()
    .split(/\s+/)
    .map((part) => part.replaceAll("\u0000", " "));
  if (parts.length === 0) return false;
  if (!matchesSimple(element, parts[parts.length - 1]!, env)) return false;
  let current: Element | null = element.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    const target = parts[i]!;
    while (current !== null && !matchesSimple(current, target, env))
      current = current.parentElement;
    if (current === null) return false;
    current = current.parentElement;
  }
  return true;
};

const resolveValue = (
  value: string,
  tokens: ReadonlyMap<string, string>,
): string => {
  let current = value;
  for (let step = 0; step < 5; step += 1) {
    const next = current.replaceAll(
      /var\((--[a-z0-9-]+)\)/g,
      (_, name: string) => tokens.get(name) ?? `var(${name})`,
    );
    if (next === current) break;
    current = next;
  }
  return current.replaceAll(
    /calc\(\s*(\d+(?:\.\d+)?)px\s*\*\s*(\d+(?:\.\d+)?)\s*\)/g,
    (_, a: string, b: string) => `${Number(a) * Number(b)}px`,
  );
};

const classesInTree = (element: Element): readonly string[] => {
  const found = new Set<string>();
  let root: Element = element;
  while (root.parentElement !== null) root = root.parentElement;
  for (const node of [root, ...root.querySelectorAll("*")]) {
    for (const token of node.classList) found.add(token);
  }
  return [...found];
};

export const computedStyleOf = (
  element: Element,
  env: DrawnEnv,
): ReadonlyMap<string, string> => {
  const tokens = env.appearance === "dark" ? DARK_TOKENS : LIGHT_TOKENS;
  const built = compiler.build([...classesInTree(element)]);
  const rules = parseRules(built, null, null);
  const props = new Map<string, string>();
  for (const rule of rules) {
    const minOk =
      rule.containerMin === null || env.containerWidth >= rule.containerMin;
    const maxOk =
      rule.containerMax === null || env.containerWidth < rule.containerMax;
    if (minOk && maxOk && matchesSelector(element, rule.selector, env)) {
      for (const [name, raw] of rule.declarations) {
        props.set(name, resolveValue(raw, tokens));
      }
    }
  }
  const inline = element.getAttribute("style");
  if (inline !== null) {
    for (const [name, raw] of parseDeclarations(inline)) {
      props.set(name, resolveValue(raw, tokens));
    }
  }
  return props;
};

const pxOf = (raw: string | undefined): number => {
  if (raw === undefined) return 0;
  const match = raw.match(/^(-?\d+(?:\.\d+)?)px$/);
  return match === null ? 0 : Number(match[1]);
};

export const boxHeightPx = (element: Element, env: DrawnEnv): number => {
  const style = computedStyleOf(element, env);
  return Math.max(pxOf(style.get("height")), pxOf(style.get("min-height")));
};

export const boxWidthPx = (element: Element, env: DrawnEnv): number => {
  const style = computedStyleOf(element, env);
  return Math.max(pxOf(style.get("width")), pxOf(style.get("min-width")));
};

export const isVisibleIn = (element: Element, env: DrawnEnv): boolean => {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    if (computedStyleOf(at, env).get("display") === "none") return false;
  }
  return true;
};

export const visibleTextIn = (root: Element, env: DrawnEnv): string => {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? "");
    } else if (node.nodeType === 1) {
      const el = node as Element;
      if (isVisibleIn(el, env)) {
        for (const child of el.childNodes) walk(child);
      }
    }
  };
  walk(root);
  return parts.join("").trim();
};

export const breakSegmentsOf = (element: Element): readonly string[] => {
  const segments: string[] = [""];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      segments[segments.length - 1] += node.textContent ?? "";
    } else if (node.nodeType === 1) {
      const el = node as Element;
      if (el.tagName.toLowerCase() === "wbr") {
        segments.push("");
      } else {
        for (const child of el.childNodes) walk(child);
      }
    }
  };
  walk(element);
  return segments.filter((part) => part.length > 0);
};

type Rgb = readonly [number, number, number];

const parseHex = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

const blend = (top: Rgb, bottom: Rgb, alpha: number): Rgb => [
  top[0] * alpha + bottom[0] * (1 - alpha),
  top[1] * alpha + bottom[1] * (1 - alpha),
  top[2] * alpha + bottom[2] * (1 - alpha),
];

const luminance = ([r, g, b]: Rgb): number => {
  const channel = (v: number) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const resolvedGround = (rawBg: string, baseInk: Rgb, baseGround: Rgb): Rgb => {
  const mixMatch = rawBg.match(
    /color-mix\(in srgb,\s*currentcolor\s+(\d+(?:\.\d+)?)%,\s*transparent\)/i,
  );
  if (mixMatch !== null)
    return blend(baseInk, baseGround, Number(mixMatch[1]) / 100);
  if (rawBg.startsWith("#")) return parseHex(rawBg);
  return baseGround;
};

const resolvedAlpha = (rawOpacity: string | undefined): number => {
  if (rawOpacity === undefined) return 1;
  if (rawOpacity.endsWith("%")) return Number(rawOpacity.slice(0, -1)) / 100;
  return Number(rawOpacity);
};

export const contrastOfElement = (
  element: Element,
  groundToken: string,
  inheritedColorToken: string,
  appearance: Appearance,
): { readonly ratio: number; readonly ink: Rgb; readonly ground: Rgb } => {
  const env: DrawnEnv = { appearance, touch: false, containerWidth: 1068 };
  const tokens = appearance === "dark" ? DARK_TOKENS : LIGHT_TOKENS;
  const style = computedStyleOf(element, env);
  const rawColor = style.get("color");
  const baseInkHex =
    rawColor !== undefined && rawColor.startsWith("#")
      ? rawColor
      : tokens.get(`--color-${inheritedColorToken}`)!;
  const baseGroundHex = tokens.get(`--color-${groundToken}`)!;
  const baseInk = parseHex(baseInkHex);
  const baseGround = parseHex(baseGroundHex);
  const ground = resolvedGround(
    style.get("background-color") ?? "transparent",
    baseInk,
    baseGround,
  );
  const ink = blend(baseInk, ground, resolvedAlpha(style.get("opacity")));
  const [hi, lo] = [luminance(ink), luminance(ground)].sort((a, b) => b - a);
  return { ratio: (hi! + 0.05) / (lo! + 0.05), ink, ground };
};
