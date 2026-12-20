import { describe, expect, test } from "bun:test";

import {
  inkProperty,
  PAGE_FONTS,
  PAGE_INKS,
  PAGE_TONES,
  PAGE_TYPES,
  toneClass,
  toneProperty,
  TONE_PARTS,
  typeProperty,
} from "../../../../../packages/protocol/src/index";
import { pageLook, PAGE_TOKENS } from "./page-look";

const stylesheet = await Bun.file(
  new URL("../../design-system.css", import.meta.url),
).text();

const blockOf = (selector: string): string => {
  const start = stylesheet.indexOf(`${selector} {`);
  return stylesheet.slice(start, stylesheet.indexOf("\n}", start));
};

const declared = (selector: string): ReadonlyMap<string, string> =>
  new Map(
    [...blockOf(selector).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(
      (match) => [match[1]!, match[2]!.trim()],
    ),
  );

const LIGHT = new Map([...declared("@theme static"), ...declared("@theme")]);

const FACES = {
  light: LIGHT,
  dark: new Map([...LIGHT, ...declared(':root[data-appearance="dark"]')]),
} as const;

const readIn =
  (tokens: ReadonlyMap<string, string>) =>
  (token: string): string =>
    tokens.get(token) ?? "";

const propertiesOf = (look: string): ReadonlyMap<string, string> =>
  new Map(
    [
      ...(look.match(/:root\{([^}]*)\}/)?.[1] ?? "").matchAll(
        /(--[a-z-]+):([^;]+)/g,
      ),
    ].map((match) => [match[1]!, match[2]!]),
  );

const luminance = (hex: string): number => {
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  return channels.reduce(
    (sum, channel, index) =>
      sum +
      (channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4) *
        [0.2126, 0.7152, 0.0722][index]!,
    0,
  );
};

const contrast = (first: string, second: string): number => {
  const [low, high] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return Math.round(((high! + 0.05) / (low! + 0.05)) * 100) / 100;
};

describe("the look Tend gives every page", () => {
  test("reads only tokens the app's design system declares", () => {
    expect([
      PAGE_TOKENS.length > 0,
      PAGE_TOKENS.filter((token) => !LIGHT.has(token)),
    ]).toEqual([true, []]);
  });

  test("names paper, ink, quiet ink and line, and each tone's fill, edge and ink, as custom properties, with the values the app has in that face", () => {
    const names = [
      ...PAGE_INKS.map(inkProperty),
      ...PAGE_TONES.flatMap((tone) =>
        TONE_PARTS.map((part) => toneProperty(tone, part)),
      ),
    ];
    const looks = (["light", "dark"] as const).map((face) =>
      propertiesOf(pageLook(face, readIn(FACES[face]))),
    );
    expect(
      looks.map((look) =>
        names.filter((name) => !(look.get(name) ?? "").startsWith("#")),
      ),
    ).toEqual([[], []]);
    expect(looks[0]!.get(inkProperty("ink"))).toBe(LIGHT.get("--color-ink")!);
    expect(looks[1]!.get(inkProperty("ink"))).toBe(
      FACES.dark.get("--color-ink")!,
    );
  });

  test("names each type size and font a page may write as a custom property, with the app's own value, and sets its own type through them", () => {
    const look = pageLook("light", readIn(LIGHT));
    const named = propertiesOf(look);
    expect([
      [...PAGE_TYPES, ...PAGE_FONTS].filter(
        (type) => (named.get(typeProperty(type)) ?? "") === "",
      ),
      named.get(typeProperty("meta")),
      named.get(typeProperty("mono")),
      look.includes(`font-family:var(${typeProperty("sans")})`),
    ]).toEqual([
      [],
      LIGHT.get("--text-meta")!,
      LIGHT.get("--font-mono")!,
      true,
    ]);
  });

  test("follows a token: when the app's value changes, the page's changes with it", () => {
    const changed = new Map([...LIGHT, ["--color-green-wash", "#123456"]]);
    expect([
      propertiesOf(pageLook("light", readIn(LIGHT))).get(
        toneProperty("good", "fill"),
      ),
      propertiesOf(pageLook("light", readIn(changed))).get(
        toneProperty("good", "fill"),
      ),
    ]).toEqual([LIGHT.get("--color-green-wash")!, "#123456"]);
  });

  test("lays the plain tone, a table's head and code on a surface of the app's own that is never darker than the page in the dark face, so nothing on a page reads as a black strip", () => {
    const grounds = (["light", "dark"] as const).map((face) => {
      const look = pageLook(face, readIn(FACES[face]));
      const turn = FACES[face].get("--color-turn")!;
      return [
        propertiesOf(look).get(toneProperty("plain", "fill")) === turn,
        look.includes(`th{background:${turn}}`),
        look.includes(`code{background:${turn};`),
        look.includes(`pre{white-space:pre-wrap;background:${turn};`),
      ];
    });
    const dark = FACES.dark;
    expect([
      grounds,
      luminance(dark.get("--color-turn")!) >=
        luminance(dark.get("--color-surface")!),
    ]).toEqual([
      [
        [true, true, true, true],
        [true, true, true, true],
      ],
      true,
    ]);
  });

  test("every ink reads on its ground at 4.5 to 1 or more in both faces: ink and quiet ink on paper, and each tone's ink on its fill", () => {
    const pairs = (["light", "dark"] as const).flatMap((face) => {
      const look = propertiesOf(pageLook(face, readIn(FACES[face])));
      const of = (name: string): string => look.get(name)!;
      return [
        {
          face,
          pair: "ink on paper",
          ratio: contrast(of(inkProperty("ink")), of(inkProperty("paper"))),
        },
        {
          face,
          pair: "quiet ink on paper",
          ratio: contrast(
            of(inkProperty("quiet-ink")),
            of(inkProperty("paper")),
          ),
        },
        ...PAGE_TONES.map((tone) => ({
          face,
          pair: `${tone} ink on its fill`,
          ratio: contrast(
            of(toneProperty(tone, "ink")),
            of(toneProperty(tone, "fill")),
          ),
        })),
      ];
    });
    expect(pairs.filter((one) => one.ratio < 4.5)).toEqual([]);
  });

  test("gives each tone a class a page writes by meaning, on a box, a chip, a cell or an svg shape, and says the face", () => {
    const look = pageLook("dark", readIn(FACES.dark));
    expect([
      PAGE_TONES.filter((tone) => !look.includes(`.${toneClass(tone)}{`)),
      look.includes("color-scheme:dark"),
    ]).toEqual([[], true]);
  });

  test("sets the page's own words: font, size, ink on paper, links, code, tables and folds, lets nothing run past its box, holds the root's words to the reading width of 720 px and leaves the body the browser's own inset, and never shrinks an svg to fit", () => {
    const look = pageLook("light", readIn(LIGHT));
    const rules = [
      "line-height:1.55;overflow-wrap:break-word;max-width:720px}",
      "box-sizing:border-box",
      "font-family:",
      "summary{",
      "details[open]>summary::before",
      "@media (pointer:coarse){summary{min-height:40px}}",
      "a{color:",
      "code{",
      "th,td{",
      "svg[viewBox]{height:auto}",
    ];
    expect([
      rules.filter((rule) => !look.includes(rule)),
      look.includes("body{"),
      look.includes("svg[viewBox]{max-width"),
      look.includes("--room"),
    ]).toEqual([[], false, false, false]);
  });

  test("breaks a word only where it would run past its box, never to squeeze a table's column, so a table too wide for a phone keeps whole words and widens its card", () => {
    const look = pageLook("light", readIn(LIGHT));
    expect([
      look.includes("overflow-wrap:break-word"),
      look.includes("overflow-wrap:anywhere"),
      look.includes("word-break"),
    ]).toEqual([true, false, false]);
  });
});
