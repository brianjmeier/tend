import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { Window } from "happy-dom";
import { compile } from "tailwindcss";

import { millisecondsOf } from "../src/browser-window";

const SHEET = fileURLToPath(
  new URL("../src/design-system.css", import.meta.url),
);

export const MOVES = [
  "press-feedback",
  "pops-in",
  "covers-in",
  "dims-in",
  "slides-in",
  "turns-in",
  "toggle-motion",
] as const;

export type Move = (typeof MOVES)[number];

export type Motion = "no-preference" | "reduce";

type Open = {
  readonly head: string;
  readonly kind: "at" | "rule" | "layer";
  readonly selector: string | null;
  decls: string;
  inner: string;
};

const selectorIn = (head: string, around: string | null): string => {
  if (around === null) return head;
  return head.includes("&")
    ? head.replaceAll("&", around)
    : `${around} ${head}`;
};

const opened = (head: string, around: Open | undefined): Open => {
  const selector = around === undefined ? null : around.selector;
  if (head.startsWith("@layer"))
    return { head, kind: "layer", selector, decls: "", inner: "" };
  if (head.startsWith("@"))
    return { head, kind: "at", selector, decls: "", inner: "" };
  return {
    head,
    kind: "rule",
    selector: selectorIn(head, selector),
    decls: "",
    inner: "",
  };
};

const closed = (block: Open): string => {
  const own =
    block.decls === ""
      ? ""
      : block.selector === null
        ? block.decls
        : `${block.selector}{${block.decls}}`;
  if (block.kind === "layer") return block.inner;
  if (block.kind === "at") return `${block.head}{${own}${block.inner}}`;
  return `${own}${block.inner}`;
};

export const flattened = (css: string): string => {
  const open: Open[] = [];
  let out = "";
  let prelude = "";
  for (const char of css) {
    if (char === "{") {
      open.push(opened(prelude.trim(), open.at(-1)));
      prelude = "";
    } else if (char === "}") {
      const block = open.pop()!;
      if (prelude.trim() !== "") block.decls += `${prelude.trim()};`;
      const above = open.at(-1);
      if (above === undefined) out += closed(block);
      else above.inner += closed(block);
      prelude = "";
    } else if (char === ";") {
      const within = open.at(-1);
      if (within !== undefined) within.decls += `${prelude.trim()};`;
      prelude = "";
    } else prelude += char;
  }
  return out;
};

export const read = async (id: string, from: string) => {
  const path = Bun.resolveSync(id, from);
  return { path, base: dirname(path), content: await Bun.file(path).text() };
};

const built = async (): Promise<string> => {
  const compiler = await compile(await Bun.file(SHEET).text(), {
    base: dirname(SHEET),
    loadStylesheet: read,
  });
  return flattened(
    compiler.build([
      ...MOVES,
      "peeks",
      "leaf",
      "transition-colors",
      "transition-transform",
    ]),
  );
};

const CSS = await built();

export type Bed = {
  readonly view: globalThis.Window;
  readonly root: HTMLElement;
  readonly drawn: (names: string) => HTMLElement;
  readonly happens: (kind: "keydown" | "pointerdown" | "pointermove") => void;
};

export type Asked = {
  readonly motion: Motion;
  readonly contrast: "more" | "no-preference";
  readonly colours: "active" | "none";
};

const MORE_CONTRAST = "@media (prefers-contrast: more)";

export const bedAsking = ({ motion, contrast, colours }: Asked): Bed => {
  const made = new Window({
    url: "http://localhost",
    settings: {
      device: { prefersReducedMotion: motion, forcedColors: colours },
    },
  });
  const css =
    contrast === "more" ? CSS.replaceAll(MORE_CONTRAST, "@media all") : CSS;
  made.document.write(
    `<!doctype html><html><head><style>${css}</style></head><body></body></html>`,
  );
  const view = made as unknown as globalThis.Window;
  return {
    view,
    root: view.document.documentElement,
    drawn: (names) => {
      const element = view.document.createElement("div");
      element.className = names;
      view.document.body.append(element);
      return element;
    },
    happens: (kind) =>
      void made.dispatchEvent(new made.Event(kind, { bubbles: true })),
  };
};

export const bedWith = (motion: Motion): Bed =>
  bedAsking({ motion, contrast: "no-preference", colours: "none" });

export const lengthsOf = (element: HTMLElement): readonly number[] =>
  element.ownerDocument
    .defaultView!.getComputedStyle(element)
    .transitionDuration.split(",")
    .filter((one) => one.trim() !== "")
    .map(millisecondsOf);

export const curveOf = (element: HTMLElement): string =>
  element.ownerDocument.defaultView!.getComputedStyle(element)
    .transitionTimingFunction;
