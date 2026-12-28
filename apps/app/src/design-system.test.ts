import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groundBedOf } from "../test-support/ground-bed";
import { Kbd } from "./kit/primitives";

const stylesheet = await Bun.file(
  new URL("./design-system.css", import.meta.url),
).text();

const fontsFolder = fileURLToPath(new URL("../public/fonts/", import.meta.url));

const APPEARANCES = [
  ["light", "@theme"],
  ["dark", ':root[data-appearance="dark"]'],
] as const;

const DARK = ':root[data-appearance="dark"]';

const FLOATING = `${DARK} :is(.floating, .floating-quiet)`;

const OVER_A_DIALOG = `${DARK}:has(.floating[aria-modal="true"])
  .floating[data-side]`;

const SOURCES = fileURLToPath(new URL("./", import.meta.url));

const WEARS_WAITS =
  /(?<![\w-])(?!data-)[a-z]+(?:-[a-z]+)*-waits\b|--color-waits\b/;

const washed = (ink: string, ground: string, share: number): string =>
  `#${[1, 3, 5]
    .map((at) =>
      Math.round(
        Number.parseInt(ink.slice(at, at + 2), 16) * share +
          Number.parseInt(ground.slice(at, at + 2), 16) * (1 - share),
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const blockOf = (selector: string): string => {
  const start = stylesheet.indexOf(`${selector} {`);
  return stylesheet.slice(start, stylesheet.indexOf("\n}", start));
};

const hexIn = (selector: string, name: string): string => {
  const hex = blockOf(selector).match(
    new RegExp(`--color-${name}: (#[0-9a-f]{6});`),
  )?.[1];
  if (hex === undefined)
    throw new Error(`${selector} declares no --color-${name}`);
  return hex;
};

const lightness = (hex: string): number => {
  const channels = [1, 3, 5].map((offset) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16),
  );
  return ((Math.max(...channels) + Math.min(...channels)) / 2 / 255) * 100;
};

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

const contrastRatio = (first: string, second: string): number => {
  const [low, high] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return (high! + 0.05) / (low! + 0.05);
};

const scrimAlphaIn = (selector: string, name: string): number => {
  const alpha = blockOf(selector).match(
    new RegExp(`--color-${name}: rgb\\(\\d+ \\d+ \\d+ / (\\d+)%\\);`),
  )?.[1];
  if (alpha === undefined)
    throw new Error(`${selector} declares no --color-${name}`);
  return Number(alpha) / 100;
};

const closedAt = (source: string, open: number): number => {
  let depth = 0;
  for (let at = open; at < source.length; at += 1) {
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    if (depth === 0) return at + 1;
  }
  return source.length;
};

/** The classes of each element's className as one look, wherever in it they are written, and of each string kept outside one. */
const looksIn = (source: string): readonly ReadonlySet<string>[] => {
  const spans = [...source.matchAll(/className=\{/g)].map((match) => {
    const open = match.index + match[0].length - 1;
    return [match.index, closedAt(source, open)] as const;
  });
  const alone = [...source.matchAll(/"[^"\n]*"|`[^`]*`/g)].filter(
    ({ index }) => !spans.some(([from, to]) => index > from && index < to),
  );
  return [
    ...spans.map(([from, to]) => source.slice(from, to)),
    ...alone.map(([text]) => text),
  ].map((text) => new Set(text.split(/[\s"'`{}(),$]+/)));
};

const FILL = /^(?:\S+:)?bg-/;

const GROUND = /^(?:\S+:)?bg-(?:card|surface|paper)$/;

const PLACED = /^(?:fixed|--z-(?:menu|dialog|drag))$/;

const ownFillsIn = (source: string): readonly string[] =>
  looksIn(source).flatMap((look) => {
    const classes = [...look];
    const has = (pattern: RegExp) => classes.some((one) => pattern.test(one));
    if (look.has("floating")) return has(FILL) ? ["a fill of its own"] : [];
    if (look.has("floating-quiet")) return [];
    if (has(/^(?:\S+:)?shadow-pop$/)) return ["the pop shadow alone"];
    if (has(PLACED) && has(GROUND)) return ["placed over the page"];
    return look.has("shadow-card") &&
      has(/^(?:bg-paper|absolute|pointer-events-auto)$/)
      ? ["the card shadow over the page"]
      : [];
  });

const PALETTES = [
  "role-1",
  "role-2",
  "role-3",
  "role-4",
  "role-5",
  "role-6",
  "role-7",
  "home",
];

describe("the design system sheet", () => {
  test("it reads utilities only from the app's own folder", () => {
    expect(stylesheet.match(/^@source .*$/gm)).toEqual(['@source "./";']);
  });

  test("it ships exactly the fonts it names", () => {
    const named = [...stylesheet.matchAll(/url\("\/fonts\/([^"]+)"\)/g)]
      .map((match) => match[1]!)
      .sort();
    expect(readdirSync(fontsFolder).sort()).toEqual(named);
  });

  test("the bundled fonts travel with their authors' notices and the Open Font License", async () => {
    const license = await Bun.file(
      new URL("../public/font-licenses.txt", import.meta.url),
    ).text();
    expect(license).toContain("Copyright 2014 The Caveat Project Authors");
    expect(license).toContain("Copyright 2024 The Geist Project Authors");
    expect(license).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(license).toContain("TERMINATION");
    expect(license).toContain("DISCLAIMER");
  });

  test("nothing is !important, and the base layer takes the browser's chrome off every button", () => {
    expect(stylesheet).not.toContain("!important");
    const button = stylesheet.match(/\n  button \{([^}]*)\}/)?.[1] ?? "";
    expect(button).toMatch(/border-width:\s*0/);
    expect(button).toMatch(/background-color:\s*transparent/);
    expect(button).toMatch(/padding:\s*0/);
  });

  test("the base layer draws the app's one focus ring round a focused button, field, select and text box, so a text box with no ring of its own, as a comment's reply, draws it too", () => {
    const ringed =
      stylesheet.match(
        /\n  ([^{}]*:focus-visible[^{}]*)\{\s*@apply outline-2 outline-solid outline-accent outline-offset-2;/,
      )?.[1] ?? "";
    expect(
      ringed
        .split(",")
        .map((one) => one.trim())
        .sort(),
    ).toEqual([
      "button:focus-visible",
      "input:focus-visible",
      "select:focus-visible",
      "textarea:focus-visible",
    ]);
  });

  test("the width variants and the dark variant use :is(), never :where()", () => {
    const variants = stylesheet.match(/^@custom-variant .*$/gm) ?? [];
    expect(variants).toHaveLength(5);
    variants.forEach((variant) => {
      expect(variant).toContain(":is(");
      expect(variant).not.toContain(":where(");
    });
  });

  test("the garden shell's colours are the sheet's own, scoped to nothing a page has to set", () => {
    expect(stylesheet.includes("data-garden-shell")).toBe(false);
    expect(
      ["paper", "paper-deep", "line", "line-strong", "selected"].map((name) =>
        hexIn("@theme", name),
      ),
    ).toEqual(["#f4f7f4", "#e8efea", "#d5dfd8", "#b6c9bd", "#dceee4"]);
    expect(
      ["paper", "ink", "muted", "line", "selected"].map((name) =>
        hexIn(':root[data-appearance="dark"]', name),
      ),
    ).toEqual(["#101915", "#edf6ef", "#bcccc2", "#304139", "#244836"]);
  });

  test("an Android phone's window under the page is the ground a phone's page draws, light and dark, so a keyboard coming up never shows black", async () => {
    const groundOn = async (folder: string) =>
      (
        await Bun.file(
          new URL(
            `../../../native/shell/android/src/main/res/${folder}/tend_ground.xml`,
            import.meta.url,
          ),
        ).text()
      ).match(/<color name="tend_ground">(#[0-9a-f]{6})<\/color>/)?.[1];
    const touch = blockOf(":root:is([data-phone], [data-tablet])");
    expect({
      window: [await groundOn("values"), await groundOn("values-night")],
      chrome: touch.includes("--color-chrome: var(--color-paper);"),
      ground: stylesheet.includes("--color-ground: var(--color-paper);"),
    }).toEqual({
      window: [hexIn("@theme", "paper"), hexIn(DARK, "paper")],
      chrome: true,
      ground: true,
    });
  });

  test("the working pulse and the wash after a move rest for a person who asks for reduced motion", () => {
    expect(stylesheet.replaceAll(/\s+/g, " ")).toContain(
      "@media (prefers-reduced-motion: reduce) { :root { --animate-working: none; --animate-route-moved: none; } }",
    );
  });

  test("the dark swap redefines tokens only", () => {
    const body = blockOf(':root[data-appearance="dark"]');
    const declarations = body
      .slice(body.indexOf("{") + 1)
      .split(";")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    declarations.forEach((declaration) =>
      expect(declaration).toMatch(/^--[a-z0-9-]+:/),
    );
  });

  test("secondary text reads on every solid surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["muted", "faint"].forEach((foreground) =>
        ["paper", "paper-deep", "surface", "card", "turn"].forEach(
          (background) =>
            expect([
              appearance,
              foreground,
              background,
              contrastRatio(
                hexIn(selector, foreground),
                hexIn(selector, background),
              ) >= 4.5,
            ]).toEqual([appearance, foreground, background, true]),
        ),
      ),
    );
  });

  test("a role's words read on its own wash in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      PALETTES.forEach((palette) =>
        expect([
          appearance,
          palette,
          contrastRatio(
            hexIn(selector, `${palette}-text`),
            hexIn(selector, `${palette}-wash`),
          ) >= 4.5,
        ]).toEqual([appearance, palette, true]),
      ),
    );
  });

  test("words that wait on you read on every solid surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["paper", "paper-deep", "surface", "card", "turn"].forEach((background) =>
        expect([
          appearance,
          background,
          contrastRatio(
            hexIn(selector, "waits-text"),
            hexIn(selector, background),
          ) >= 4.5,
        ]).toEqual([appearance, background, true]),
      ),
    );
  });

  test("the number in a count that waits on you reads on its amber in both appearances", () => {
    expect(
      APPEARANCES.map(
        ([, selector]) =>
          contrastRatio(hexIn(selector, "paper"), hexIn(selector, "waits")) >=
          4.5,
      ),
    ).toEqual([true, true]);
  });

  test("the waits-on-you mark stands out on whatever floats in the dark, on the row you are on, and on a popup over an open dialog", () => {
    const short = [FLOATING, OVER_A_DIALOG].flatMap((selector) =>
      ["surface-strong", "hover", "selected"]
        .filter((name) =>
          name === "surface-strong"
            ? true
            : blockOf(selector).includes(`--color-${name}: #`),
        )
        .filter(
          (name) =>
            contrastRatio(
              hexIn(DARK, "waits"),
              hexIn(
                selector === FLOATING && name === "surface-strong"
                  ? DARK
                  : selector,
                name,
              ),
            ) < 3,
        )
        .map((name) => `${selector}: ${name}`),
    );
    expect(short).toEqual([]);
  });

  test("what changed in a drawing or in code has its own colour, which reads on every surface it is drawn on and on its own wash there", () => {
    const used = ["waits", "waits-text", "red", "green", "amber", "accent"];
    APPEARANCES.forEach(([appearance, selector]) =>
      expect([
        appearance,
        used.filter(
          (name) => hexIn(selector, name) === hexIn(selector, "changed"),
        ),
        ["paper", "paper-deep", "surface", "card"].filter(
          (ground) =>
            contrastRatio(hexIn(selector, "changed"), hexIn(selector, ground)) <
            4.5,
        ),
        ["paper", "paper-deep", "surface", "card"].filter(
          (ground) =>
            contrastRatio(
              hexIn(selector, "changed"),
              washed(hexIn(selector, "changed"), hexIn(selector, ground), 0.1),
            ) < 4.5,
        ),
      ]).toEqual([appearance, [], [], []]),
    );
  });

  test("only what waits on you wears its colour: every part takes it by name from one file, so nothing else can, in code or in a stylesheet", async () => {
    const declared = /--color-waits(?:-text)?: #[0-9a-f]{6};/g;
    const naming = await Promise.all(
      [...new Bun.Glob("**/*.{ts,tsx,css}").scanSync(SOURCES)]
        .filter((path) => !path.includes(".test."))
        .map(async (path) => {
          const words = await Bun.file(`${SOURCES}${path}`).text();
          const used =
            path === "design-system.css"
              ? words.replaceAll(declared, "")
              : words;
          return WEARS_WAITS.test(used) ? [path] : [];
        }),
    );
    expect(naming.flat().sort()).toEqual([
      "descriptions/region-kinds/page-look.ts",
      "kit/waits.ts",
    ]);
  });

  test("the colour that waits on you is caught in any utility that wears it, and a part's own name for a wait is not", () => {
    const worn = [
      "bg-waits",
      "before:bg-waits/20",
      "border-l-waits",
      "decoration-waits",
      "shadow-waits",
      "from-waits",
      "divide-waits",
      "caret-waits",
      "accent-waits",
      "ring-offset-waits",
      "text-waits-text",
      "bg-(--color-waits)",
      "color: var(--color-waits-text);",
    ];
    expect([
      worn.filter((one) => !WEARS_WAITS.test(one)),
      ["data-waits", "data-waits-dot", "[data-waits]", "waits"].filter((one) =>
        WEARS_WAITS.test(one),
      ),
    ]).toEqual([[], []]);
  });

  test("the waits-on-you mark stands out from every solid surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["paper", "paper-deep", "surface", "card", "turn"].forEach((background) =>
        expect([
          appearance,
          background,
          contrastRatio(
            hexIn(selector, "waits"),
            hexIn(selector, background),
          ) >= 3,
        ]).toEqual([appearance, background, true]),
      ),
    );
  });

  test("the chrome's words read on every chrome shade in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["chrome-ink", "chrome-muted", "chrome-faint"].forEach((foreground) =>
        ["chrome", "chrome-raised", "chrome-high"].forEach((background) =>
          expect([
            appearance,
            foreground,
            background,
            contrastRatio(
              hexIn(selector, foreground),
              hexIn(selector, background),
            ) >= 4.5,
          ]).toEqual([appearance, foreground, background, true]),
        ),
      ),
    );
  });

  test("the chrome's words and quiet words read on its field in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["chrome-ink", "chrome-muted", "chrome-faint"].forEach((foreground) =>
        expect([
          appearance,
          foreground,
          contrastRatio(
            hexIn(selector, foreground),
            hexIn(selector, "chrome-field"),
          ) >= 4.5,
        ]).toEqual([appearance, foreground, true]),
      ),
    );
  });

  test("in the light appearance the chrome is paper one step deeper than the pane, its selected row deeper again, and the pane stays the brightest", () => {
    const [paper, field, chrome, raised, high, ink] = [
      "paper",
      "chrome-field",
      "chrome",
      "chrome-raised",
      "chrome-high",
      "chrome-ink",
    ].map((name) => luminance(hexIn("@theme", name)));
    expect([
      paper! >= field!,
      field! > chrome!,
      chrome! > raised!,
      raised! > high!,
      high! > ink!,
    ]).toEqual([true, true, true, true, true]);
  });

  test("in the light appearance the pane keeps a thin edge against the chrome, and in the dark it has none", () => {
    expect([
      hexIn("@theme", "chrome-edge") !== hexIn("@theme", "paper"),
      blockOf(':root[data-appearance="dark"]').includes(
        "--color-chrome-edge: transparent;",
      ),
    ]).toEqual([true, true]);
  });

  test("the chrome's focus line, a press drawn in its accent, the waits-on-you mark and a role's mark stand out on the chrome in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) => {
      const shades = ["chrome", "chrome-raised", "chrome-high", "chrome-field"];
      expect([
        appearance,
        shades.filter(
          (shade) =>
            contrastRatio(
              hexIn(selector, "chrome-focus"),
              hexIn(selector, shade),
            ) < 3,
        ),
        contrastRatio(
          hexIn(selector, "accent-foreground"),
          hexIn(selector, "chrome-focus"),
        ) >= 4.5,
        contrastRatio(hexIn(selector, "waits"), hexIn(selector, "chrome")) >= 3,
        PALETTES.map((palette) =>
          palette === "role-6" ? "role-6-scarf" : `${palette}-mark`,
        ).filter(
          (mark) =>
            contrastRatio(hexIn(selector, mark), hexIn(selector, "chrome")) < 3,
        ),
      ]).toEqual([appearance, [], true, true, []]);
    });
  });

  test("the chrome's shades are the mint palette's own, a cool tint deeper than the page in both appearances", () => {
    const shades = [
      "chrome",
      "chrome-raised",
      "chrome-high",
      "chrome-ink",
      "chrome-muted",
      "chrome-focus",
      "chrome-field",
    ];
    expect(shades.map((name) => hexIn("@theme", name))).toEqual([
      "#e5ede7",
      "#dde7e1",
      "#d0e4d8",
      "#12271f",
      "#40544b",
      "#14694d",
      "#eef3f0",
    ]);
    expect(
      shades.map((name) => hexIn(':root[data-appearance="dark"]', name)),
    ).toEqual([
      "#0a110e",
      "#16211c",
      "#213129",
      "#edf6ef",
      "#bcccc2",
      "#87dfb9",
      "#16211c",
    ]);
  });

  test("the chrome frames the page and raised things sit above it: chrome deepest, then paper, then the card, in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) => {
      const [chrome, paper, surface] = ["chrome", "paper", "surface"].map(
        (name) => luminance(hexIn(selector, name)),
      );
      expect([
        appearance,
        chrome! < paper!,
        paper! < surface!,
        hexIn(selector, "card") === hexIn(selector, "surface"),
      ]).toEqual([appearance, true, true, true]);
    });
    expect([hexIn("@theme", "surface"), hexIn("@theme", "card")]).toEqual([
      "#ffffff",
      "#ffffff",
    ]);
  });

  test("in the dark each step up is about 6 points lighter than the one it is over: the page, a card, whatever floats, and the row you are on in it", () => {
    const steps = [
      hexIn(DARK, "paper"),
      hexIn(DARK, "card"),
      hexIn(DARK, "surface-strong"),
      hexIn(FLOATING, "hover"),
    ].map(lightness);
    expect(
      steps.slice(1).filter((step, at) => {
        const rise = step - steps[at]!;
        return rise < 5 || rise > 7;
      }),
    ).toEqual([]);
  });

  test("words read on whatever floats in the dark, and on a popup over an open dialog, on their rows, their selected row and their presses", () => {
    const tokens = (selectors: readonly string[]) => (name: string) => {
      const declares = selectors.find((selector) =>
        blockOf(selector).includes(`--color-${name}: #`),
      );
      return hexIn(declares ?? DARK, name);
    };
    const short = [[FLOATING], [OVER_A_DIALOG, FLOATING]].flatMap(
      (selectors) => {
        const drawn = tokens(selectors);
        return [
          ["surface-strong", "hover", "selected", "control"].flatMap((ground) =>
            ["ink", "muted", "faint", "accent-text"].map(
              (word) => [ground, word] as const,
            ),
          ),
          ["surface-strong", "hover"].flatMap((ground) =>
            ["green", "amber", "red", "waits-text"].map(
              (word) => [ground, word] as const,
            ),
          ),
        ]
          .flat()
          .filter(
            ([ground, word]) => contrastRatio(drawn(word), drawn(ground)) < 4.5,
          )
          .map(([ground, word]) => `${selectors[0]}: ${word} on ${ground}`);
      },
    );
    expect(short).toEqual([]);
  });

  test("a popup over an open dialog is one step lighter than the dialog in the dark, and no lighter once the dialog has gone", () => {
    const drawn = (appearance: "light" | "dark", dialog: string) => {
      const bed = groundBedOf(
        `${dialog}<div id="popup" class="floating" data-side="bottom"></div>`,
        appearance,
      );
      return bed.ground(bed.root.querySelector("#popup")!);
    };
    const open = '<div class="floating" role="dialog" aria-modal="true"></div>';
    const channels = (hex: string) =>
      [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    const step = hexIn(DARK, "surface-strong");
    const over = hexIn(OVER_A_DIALOG, "surface-strong");
    const rise = lightness(over) - lightness(step);
    expect({
      over: drawn("dark", open),
      alone: drawn("dark", ""),
      light: drawn("light", open),
      isAStep: rise >= 5 && rise <= 7,
    }).toEqual({
      over: channels(over),
      alone: channels(step),
      light: channels("#ffffff"),
      isAStep: true,
    });
  });

  test("whatever floats is drawn on its own step in the dark, with its rows one step up, and as it always was in the light, on the page and on the chrome", () => {
    const html = (on: string): string =>
      `<div ${on}><div id="floats" class="floating"><p id="row" class="bg-hover">Rename</p><p id="nested" class="bg-card">A card in it</p></div></div>`;
    const drawn = (appearance: "light" | "dark", on: string) => {
      const bed = groundBedOf(html(on), appearance);
      return ["floats", "row", "nested"].map(
        (id) =>
          `#${bed
            .ground(bed.root.querySelector(`#${id}`)!)
            .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
            .join("")}`,
      );
    };
    const quiet = (appearance: "light" | "dark") => {
      const bed = groundBedOf(
        '<div id="floats" class="floating-quiet bg-paper shadow-card"></div>',
        appearance,
      );
      return bed.ground(bed.root.querySelector("#floats")!);
    };
    const step = hexIn(DARK, "surface-strong");
    expect([quiet("dark"), quiet("light")]).toEqual(
      [step, hexIn("@theme", "paper")].map((hex) =>
        [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)),
      ),
    );
    const chrome = 'data-ground="chrome"';
    expect({
      dark: drawn("dark", ""),
      darkChrome: drawn("dark", chrome),
      light: drawn("light", ""),
      lightChrome: drawn("light", chrome),
    }).toEqual({
      dark: [step, hexIn(FLOATING, "hover"), step],
      darkChrome: [step, hexIn(FLOATING, "hover"), step],
      light: ["#ffffff", hexIn("@theme", "hover"), "#ffffff"],
      lightChrome: [
        hexIn("@theme", "chrome-field"),
        hexIn("@theme", "chrome-raised"),
        hexIn("@theme", "chrome-field"),
      ],
    });
  });

  test("a look that floats and picks its own fill is found however its classes are written", () => {
    expect(
      [
        '<div className="floating bg-card p-1" />',
        '<div className={cx("floating p-1", "bg-card")} />',
        "<div className={`floating ${wide} bg-surface`} />",
        'const PANEL = "rounded-menu bg-card shadow-pop";',
        "<div className={`rounded-menu bg-card shadow-pop ${wide}`} />",
        '<div role="menu" className="fixed z-30 bg-card p-1" />',
        '<div className="z-[var(--z-menu)] bg-surface p-1" />',
        '<div className="fixed bottom-0 bg-surface shadow-card" />',
        '<div className="absolute bg-surface shadow-card" />',
        '<div className="pointer-events-auto bg-paper shadow-card" />',
        '<div className="floating p-1" />',
        '<div className={cx(POPUP, "w-max")} />',
        '<div className="fixed bottom-0 floating-quiet bg-surface" />',
        '<div className="rounded-card bg-card shadow-card" />',
      ].map((source) => ownFillsIn(source).length > 0),
    ).toEqual([...Array(10).fill(true), ...Array(4).fill(false)]);
  });

  test("nothing in the app floats on a fill of its own, but what you work in, what fills the screen and what draws its own ground", async () => {
    const found = await Promise.all(
      [...new Bun.Glob("**/*.tsx").scanSync(SOURCES)]
        .filter((path) => !path.endsWith(".test.tsx"))
        .map(async (path) =>
          ownFillsIn(await Bun.file(`${SOURCES}${path}`).text()).map(
            (why) => `${path}: ${why}`,
          ),
        ),
    );
    expect(found.flat().sort()).toEqual([
      "descriptions/parts/plots/questions.tsx: placed over the page",
      "descriptions/parts/sidebar/sidebar.tsx: the pop shadow alone",
      "descriptions/parts/sidebar/sidebar.tsx: the pop shadow alone",
      "descriptions/parts/tendy/tendy.tsx: the pop shadow alone",
      "descriptions/parts/toast/toast.tsx: the pop shadow alone",
      "overlay/overlay-app.tsx: the pop shadow alone",
      "phone/pairing-screen.tsx: the pop shadow alone",
      "terminal/panel.tsx: the pop shadow alone",
    ]);
  });

  test("a keyboard chip on the dark chrome draws its own words' colour on a wash of them", () => {
    const dark = blockOf(':root[data-appearance="dark"]');
    const kbd = renderToStaticMarkup(createElement(Kbd, null, "K"));
    expect([
      dark.includes(
        "--color-chrome-chip: color-mix(in srgb, currentColor 12%, transparent);",
      ),
      dark.includes("--color-chrome-chip-ink: currentColor;"),
      kbd.includes("bg-chip text-chip-ink"),
    ]).toEqual([true, true, true]);
  });

  test("a terminal's focus line stands out from the terminal in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      expect([
        appearance,
        contrastRatio(
          hexIn(selector, "terminal-focus"),
          hexIn(selector, "terminal"),
        ) >= 3,
      ]).toEqual([appearance, true]),
    );
  });

  test("a role's mark stands out from every solid surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      PALETTES.forEach((palette) =>
        ["paper", "paper-deep", "surface", "card"].forEach((background) =>
          expect([
            appearance,
            palette,
            background,
            contrastRatio(
              hexIn(selector, `${palette}-mark`),
              hexIn(selector, background),
            ) >= 3,
          ]).toEqual([appearance, palette, background, true]),
        ),
      ),
    );
  });

  test("a press's word reads on the accent it is drawn on in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      expect([
        appearance,
        contrastRatio(
          hexIn(selector, "accent-foreground"),
          hexIn(selector, "accent"),
        ) >= 4.5,
      ]).toEqual([appearance, true]),
    );
  });

  test("a terminal's words read on the terminal surface in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["terminal-ink", "terminal-muted"].forEach((foreground) =>
        expect([
          appearance,
          foreground,
          contrastRatio(
            hexIn(selector, foreground),
            hexIn(selector, "terminal"),
          ) >= 4.5,
        ]).toEqual([appearance, foreground, true]),
      ),
    );
  });

  test("a toast's words read on it and on its raised press, and the toast stands apart from the page, in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      expect([
        appearance,
        contrastRatio(hexIn(selector, "toast-ink"), hexIn(selector, "toast")) >=
          4.5,
        contrastRatio(
          hexIn(selector, "toast-muted"),
          hexIn(selector, "toast"),
        ) >= 4.5,
        contrastRatio(
          hexIn(selector, "toast-ink"),
          hexIn(selector, "toast-raised"),
        ) >= 4.5,
        contrastRatio(hexIn(selector, "toast"), hexIn(selector, "paper")) >= 3,
      ]).toEqual([appearance, true, true, true, true]),
    );
  });

  test("the strong scrim dims the page more than the scrim does in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      expect([
        appearance,
        scrimAlphaIn(selector, "scrim-strong") >
          scrimAlphaIn(selector, "scrim"),
      ]).toEqual([appearance, true]),
    );
  });

  test("the desktop type steps down from the wordmark and pane title through prose, the UI and meta to a fact", () => {
    const px = (name: string): number =>
      Number(
        blockOf("@theme").match(new RegExp(`--text-${name}: (\\d+)px;`))?.[1],
      );
    expect(
      ["wordmark", "pane-title", "prose", "ui", "meta", "fact"].map(px),
    ).toEqual([27, 16, 15, 14, 13, 11]);
  });

  test("cards, presses and rows are a little rounder on the desktop, and rounder still on a phone or tablet", () => {
    const px = (selector: string, name: string): number =>
      Number(
        blockOf(selector).match(new RegExp(`--radius-${name}: (\\d+)px;`))?.[1],
      );
    expect(["card", "press", "row"].map((name) => px("@theme", name))).toEqual([
      16, 10, 10,
    ]);
    expect(
      ["card", "press", "row"].filter(
        (name) =>
          px(":root:is([data-phone], [data-tablet])", name) <=
          px("@theme", name),
      ),
    ).toEqual([]);
    for (const selector of [
      "@theme",
      ":root:is([data-phone], [data-tablet])",
    ]) {
      expect(px(selector, "menu") - px(selector, "row")).toBe(4);
    }
  });

  test("a measured figure is set larger than a page heading", () => {
    const px = (name: string): number =>
      Number(
        blockOf("@theme").match(new RegExp(`--text-${name}: (\\d+)px;`))?.[1],
      );
    expect(px("figure") > px("page-heading")).toBe(true);
  });

  test("a column's least width is a token in rem wide enough for a card's content, and four columns with their gaps fit the 992 pixels a 1024 pixel window gives a board", () => {
    const pixels =
      Number(
        blockOf("@theme").match(
          /--container-column:\s*(\d+(?:\.\d+)?)rem;/,
        )?.[1],
      ) * 16;
    expect([pixels >= 220, 4 * pixels + 3 * 10 <= 992]).toEqual([true, true]);
  });

  test("a lane's edge stands out from the page and from a note's card in both appearances", () => {
    APPEARANCES.forEach(([appearance, selector]) =>
      ["paper", "card"].forEach((ground) =>
        expect([
          appearance,
          ground,
          contrastRatio(hexIn(selector, "line"), hexIn(selector, ground)) > 1.2,
        ]).toEqual([appearance, ground, true]),
      ),
    );
  });
});

test("the phone and tablet share the one palette and only derive their chrome from it", () => {
  const touchBlocks =
    stylesheet.match(
      /^:root:is\(\[data-phone\], \[data-tablet\]\)[^{]*\{[^}]*\}/gm,
    ) ?? [];
  expect(touchBlocks.length).toBeGreaterThan(0);
  expect(
    touchBlocks.filter((block) => /--color-[a-z0-9-]+: (#|rgb)/.test(block)),
  ).toEqual([]);
  expect(stylesheet).not.toContain(
    ":root:is([data-phone], [data-tablet])[data-appearance=",
  );
});

test("text stays legible across the page, cards, controls and drawer in both appearances", () => {
  for (const [, theme] of APPEARANCES) {
    const ratio = (text: string, surface: string) =>
      contrastRatio(hexIn(theme, text), hexIn(theme, surface));
    for (const background of ["paper", "surface", "card", "turn", "selected"]) {
      for (const label of ["ink", "muted", "faint", "accent-text"])
        expect(ratio(label, background)).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio("accent-foreground", "accent")).toBeGreaterThanOrEqual(4.5);
  }
});

test("before anything is drawn the page says it is made for both looks, and runs what remembers the last one ahead of its styles and its app", async () => {
  const page = await Bun.file(new URL("../index.html", import.meta.url)).text();
  const head = page.slice(0, page.indexOf("</head>"));
  expect([
    head.includes('<meta name="color-scheme" content="light dark" />'),
    head.includes('<script src="/first-look.js"></script>'),
    head.indexOf('name="color-scheme"') < head.indexOf("/first-look.js"),
  ]).toEqual([true, true, true]);
});

test("the viewport reaches both phone bars while controls clear the cutout, using system safe areas or the Android insets once", async () => {
  const page = await Bun.file(new URL("../index.html", import.meta.url)).text();
  expect(page).toContain("viewport-fit=cover");
  const compact = stylesheet.replace(/\s+/g, "");
  for (const edge of ["top", "bottom", "left", "right"]) {
    expect(compact).toContain(
      `var(--android-${edge},env(safe-area-inset-${edge},0px))`,
    );
  }
  expect(compact).toContain("--safe-area-inset-bottom:var(--screen-bottom,");
  expect(
    blockOf(":root[data-phone] [data-window]:has([data-phone-talk])"),
  ).toContain("var(--color-surface)");
});
