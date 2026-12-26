const MARKED =
  "text-ink before:mr-1.5 before:inline-block before:size-1.5 before:align-[1px] before:flex-none before:rounded-full before:bg-waits";

/** How a part shows that something waits on the person: a mark, a count or a dot, never a filled block. `marked` is for words with no mark beside them. */
export const WAITS = {
  dot: "border-waits bg-waits",
  count: "bg-waits text-paper",
  glyph: "text-waits",
  words: "text-waits-text",
  marked: MARKED,
  chip: `${MARKED} ring-1 ring-inset ring-line`,
  line: "bg-card text-ink ring-1 ring-inset ring-line",
} as const;

/** A caution's mark: never round, so it is told from what waits on the person without its colour. */
export const CAUTION_MARK = "rotate-45 rounded-[1px] bg-amber";
