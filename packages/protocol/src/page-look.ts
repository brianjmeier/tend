export const PAGE_TONES = ["plain", "good", "warn", "waits"] as const;

export type PageTone = (typeof PAGE_TONES)[number];

export const PAGE_INKS = ["paper", "ink", "quiet-ink", "line"] as const;

export type PageInk = (typeof PAGE_INKS)[number];

export const TONE_PARTS = ["fill", "edge", "ink"] as const;

export type TonePart = (typeof TONE_PARTS)[number];

export const PAGE_TYPES = ["prose", "meta", "heading", "subheading"] as const;

export type PageType = (typeof PAGE_TYPES)[number];

export const PAGE_FONTS = ["sans", "mono"] as const;

export type PageFont = (typeof PAGE_FONTS)[number];

export const QUIET_CLASS = "quiet";

export const toneClass = (tone: PageTone): string => `tone-${tone}`;

export const toneProperty = (tone: PageTone, part: TonePart): string =>
  `--tone-${tone}-${part}`;

export const inkProperty = (ink: PageInk): string => `--${ink}`;

export const typeProperty = (type: PageType | PageFont): string => `--${type}`;

export const typeVariable = (type: PageType | PageFont): string =>
  `var(${typeProperty(type)})`;

export const inkVariable = (ink: PageInk): string => `var(${inkProperty(ink)})`;

export const toneVariable = (tone: PageTone, part: TonePart): string =>
  `var(${toneProperty(tone, part)})`;

export const PAGE_CLASSES: readonly string[] = [
  ...PAGE_TONES.map(toneClass),
  QUIET_CLASS,
];

export const PAGE_SHOWING_WORDS = 200;

export const PAGE_ALL_WORDS = 1200;

export const PAGE_RUN_WORDS = 40;

export const PAGE_PROSE_RUN = 12;

const listed = (all: readonly string[]): string =>
  `${all.slice(0, -1).join(", ")} or ${all.at(-1)}`;

const TONE_CLASSES = listed(
  PAGE_TONES.map((tone) => `class="${toneClass(tone)}"`),
);

const INK_VARIABLES = listed([
  ...PAGE_INKS.map(inkVariable),
  ...TONE_PARTS.map((part) => toneVariable("good", part)),
]);

export const PAGE_COLOURS = `Tend colours the page so it reads in light and dark: write ${TONE_CLASSES} on a box, a chip, a table cell or an svg shape (a tone stands on an element that says its state in words, so a page has no legend), and ${INK_VARIABLES} (any tone for good) in a style; currentColor, transparent, inherit and none pass, and a colour written out, as #hex, rgb(), hsl() or a named colour, is refused`;

const TYPE_VARIABLES = listed(PAGE_TYPES.map(typeVariable));

const FONT_VARIABLES = listed(PAGE_FONTS.map(typeVariable));

export const PAGE_TYPE = `Tend sets the page's type: headings, small and code carry its sizes, a style writes ${TYPE_VARIABLES} as a font-size and ${FONT_VARIABLES} as a font-family, font takes only inherit, so size and family are set apart, and a class is a tone, class="${QUIET_CLASS}" for quieter words, or one the page's own <style> defines; a font-size or font-family written out, any other font, and a class nothing on the page defines, are refused`;

export const PAGE_BOUNDS = `a page shows at most ${PAGE_SHOWING_WORDS} words of prose before anything is pressed, prose being any run of more than ${PAGE_PROSE_RUN} words (a heading, a label, a chip or a table cell is not prose), and holds at most ${PAGE_ALL_WORDS.toLocaleString("en-US")} in all, with no paragraph, list item, table cell or code block over ${PAGE_RUN_WORDS}: a board is a picture, a table, or one short line per item, and reference goes behind <details> with a <summary> that says what is inside`;
