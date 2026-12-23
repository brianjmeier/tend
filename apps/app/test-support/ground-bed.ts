import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { Window } from "happy-dom";
import { compile } from "tailwindcss";

import { flattened, read } from "./motion-bed";

const SHEET = fileURLToPath(
  new URL("../src/design-system.css", import.meta.url),
);

export type Appearance = "light" | "dark";

type Rgba = { readonly channels: readonly number[]; readonly alpha: number };

const compiler = await compile(await Bun.file(SHEET).text(), {
  base: dirname(SHEET),
  loadStylesheet: read,
});

const classesIn = (html: string): readonly string[] => [
  ...new Set(
    [...html.matchAll(/class="([^"]*)"/g)]
      .flatMap((found) => found[1]!.split(/\s+/))
      .filter((one) => one !== ""),
  ),
];

const parsed = (written: string): Rgba | null => {
  const hex = written.match(/^#([0-9a-f]{6})$/i);
  if (hex !== null)
    return {
      channels: [0, 2, 4].map((at) =>
        Number.parseInt(hex[1]!.slice(at, at + 2), 16),
      ),
      alpha: 1,
    };
  const rgb = written.match(
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/,
  );
  if (rgb === null) return null;
  const alpha =
    rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] === "%" ? 100 : 1);
  return { channels: [rgb[1], rgb[2], rgb[3]].map(Number), alpha };
};

const over = (top: Rgba, under: readonly number[]): readonly number[] =>
  top.channels.map(
    (channel, at) => channel * top.alpha + under[at]! * (1 - top.alpha),
  );

const luminance = (channels: readonly number[]): number =>
  channels.reduce((sum, channel, at) => {
    const unit = channel / 255;
    return (
      sum +
      (unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4) *
        [0.2126, 0.7152, 0.0722][at]!
    );
  }, 0);

export const ratioOf = (
  first: readonly number[],
  second: readonly number[],
): number => {
  const [low, high] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return Math.round(((high! + 0.05) / (low! + 0.05)) * 100) / 100;
};

export type GroundBed = {
  readonly root: HTMLElement;
  readonly ground: (element: Element) => readonly number[];
  readonly ink: (element: Element) => readonly number[];
  readonly contrast: (element: Element) => number;
  readonly outline: (element: Element) => readonly number[];
};

export const groundBedOf = (
  html: string,
  appearance: Appearance,
): GroundBed => {
  const made = new Window({ url: "http://localhost" });
  const css = flattened(compiler.build([...classesIn(html)]));
  made.document.write(
    `<!doctype html><html data-appearance="${appearance}"><head><style>${css}</style></head><body>${html}</body></html>`,
  );
  const view = made as unknown as globalThis.Window;
  const style = (element: Element) => view.getComputedStyle(element);
  const colour = (
    element: Element,
    property: "color" | "backgroundColor" | "outlineColor",
  ): Rgba => {
    const written = style(element)[property];
    const found = parsed(written);
    if (found === null)
      throw new Error(
        `the ${property} drawn on <${element.tagName.toLowerCase()} class="${element.getAttribute("class")}"> does not resolve: "${written}"`,
      );
    return found;
  };
  const haloOf = (leaf: Element): Rgba => {
    const drawn = style(leaf).boxShadow;
    const mixed = /color-mix\(in srgb, currentColor ([\d.]+)%, ([^)]+)\)/.exec(
      drawn,
    );
    const base = mixed === null ? null : parsed(mixed[2]!.trim());
    if (mixed === null || base === null)
      throw new Error(
        `the halo of a leaf that waits does not resolve: "${drawn}"`,
      );
    return {
      channels: over(
        {
          channels: colour(leaf, "color").channels,
          alpha: Number.parseFloat(mixed[1]!) / 100,
        },
        base.channels,
      ),
      alpha: 1,
    };
  };
  const ground = (element: Element): readonly number[] => {
    const layers: Rgba[] = [];
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      const halo = at.matches('[data-leaf][data-look="waits"]')
        ? haloOf(at)
        : null;
      const written = halo === null ? style(at).backgroundColor : "";
      const found =
        halo ??
        (written === "" || written === "transparent" ? null : parsed(written));
      if (written !== "" && written !== "transparent" && found === null)
        throw new Error(
          `the ground drawn on <${at.tagName.toLowerCase()} class="${at.getAttribute("class")}"> does not resolve: "${written}"`,
        );
      if (found !== null && found.alpha > 0) layers.push(found);
      if (found !== null && found.alpha === 1)
        return layers.reduceRight<readonly number[]>(
          (under, layer) => over(layer, under),
          [255, 255, 255],
        );
    }
    throw new Error("nothing under the element draws a solid ground");
  };
  const faded = (element: Element): number => {
    let alpha = 1;
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      const written = style(at).opacity;
      alpha *= written === "" ? 1 : Number(written);
    }
    return alpha;
  };
  const ink = (element: Element): readonly number[] => {
    const drawn = colour(element, "color");
    return over(
      { channels: drawn.channels, alpha: drawn.alpha * faded(element) },
      ground(element),
    );
  };
  return {
    root: view.document.documentElement,
    ground,
    ink,
    contrast: (element) => ratioOf(ink(element), ground(element)),
    outline: (element) =>
      over(colour(element, "outlineColor"), ground(element)),
  };
};
