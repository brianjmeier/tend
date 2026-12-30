const MARKED =
  "text-ink before:mr-1.5 before:inline-block before:size-1.5 before:align-[1px] before:flex-none before:rounded-full before:bg-waits";

export const WAITS = {
  dot: "border-waits bg-waits forced-colors:forced-color-adjust-none forced-colors:border-[Highlight] forced-colors:bg-[Highlight]",
  count: "bg-waits text-paper",
  glyph: "text-waits",
  words: "text-waits-text",
  marked: MARKED,
  chip: `${MARKED} ring-1 ring-inset ring-line`,
  line: "bg-card text-ink ring-1 ring-inset ring-line",
} as const;

export const CAUTION_MARK = "rotate-45 rounded-[1px] bg-amber";
