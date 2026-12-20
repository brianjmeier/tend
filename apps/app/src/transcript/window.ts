import type { Row } from "../../../../packages/protocol/src/index";

export const WINDOW = 200;

export type Reveal = {
  readonly boundary: number | null;
  readonly count: number;
};

export const NOTHING_REVEALED: Reveal = { boundary: null, count: 0 };

export type Shown = {
  readonly boundary: number | null;
  readonly start: number;
  readonly shown: readonly Row[];
  readonly below: boolean;
};

const isBoundary = (row: Row): boolean =>
  row.row.kind === "compacted" || row.row.kind === "startedOver";

export const shownOf = (
  rows: readonly Row[],
  reveal: Reveal,
  following: boolean,
): Shown => {
  const boundaryAt = rows.reduce(
    (last, row, at) => (isBoundary(row) ? at : last),
    -1,
  );
  const boundary = rows[boundaryAt]?.n ?? null;
  const revealed = reveal.boundary === boundary ? reveal.count : 0;
  const windowStart = Math.max(
    0,
    Math.max(0, rows.length - WINDOW, boundaryAt) - revealed,
  );
  const start = following
    ? Math.max(windowStart, rows.length - WINDOW * 2)
    : windowStart;
  const shown = rows.slice(start, start + WINDOW * 2);
  return { boundary, start, shown, below: start + shown.length < rows.length };
};

export const revealedMore = (
  reveal: Reveal,
  boundary: number | null,
  more: number,
): Reveal => ({
  boundary,
  count: Math.max(0, (reveal.boundary === boundary ? reveal.count : 0) + more),
});

export const earlierWords = (start: number): string =>
  `show ${Math.min(WINDOW, start)} earlier · ${start} above`;
