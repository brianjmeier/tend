import type { Row } from "../../../../packages/protocol/src/index";

export const WINDOW = 200;

export type Reveal = {
  readonly boundary: number | null;
  readonly first: number | null;
};

export const NOTHING_REVEALED: Reveal = { boundary: null, first: null };

export type Shown = {
  readonly boundary: number | null;
  readonly start: number;
  readonly shown: readonly Row[];
  readonly below: boolean;
};

const isBoundary = (row: Row): boolean =>
  row.row.kind === "compacted" || row.row.kind === "startedOver";

// Keep a row number while reading, independent of new messages at the end.
// At the top, include any older page as soon as it arrives.
export const revealAt = (
  rows: readonly Row[],
  boundary: number | null,
  start: number,
): Reveal => ({
  // A boundary uncovered by paging backward predates this reading position.
  boundary: boundary ?? rows[0]?.n ?? null,
  first: start <= 0 ? 0 : (rows[start]?.n ?? null),
});

export const shownOf = (
  rows: readonly Row[],
  reveal: Reveal,
  following: boolean,
): Shown => {
  let boundaryAt = rows.length - 1;
  while (boundaryAt >= 0 && !isBoundary(rows[boundaryAt]!)) boundaryAt--;
  const boundary = rows[boundaryAt]?.n ?? null;
  const newerBoundary =
    boundary !== null &&
    (reveal.boundary === null || boundary > reveal.boundary);
  const first = newerBoundary ? null : reveal.first;
  let start = Math.max(0, rows.length - WINDOW, boundaryAt);
  if (first !== null) {
    const at = rows.findIndex((row) => row.n >= first);
    if (at >= 0) start = Math.min(start, at);
  }
  if (following) start = Math.max(start, rows.length - WINDOW * 2);
  const shown = rows.slice(start, start + WINDOW * 2);
  return { boundary, start, shown, below: start + shown.length < rows.length };
};
