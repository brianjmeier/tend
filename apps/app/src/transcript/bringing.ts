import type { Cursor, Row } from "../../../../packages/protocol/src/index";
import type { AboveShown } from "../conversation/above";
import type { HistoryView } from "../conversation/live";
import type { Hit } from "./finding";
import { revealedTo } from "./reading";
import { revealAt, type Reveal, type Shown } from "./window";

export type Bring =
  | { readonly kind: "drawn" }
  | { readonly kind: "wait" }
  | { readonly kind: "lost" }
  | { readonly kind: "reveal"; readonly reveal: Reveal }
  | { readonly kind: "read"; readonly at: Cursor }
  | { readonly kind: "readAbove" };

export type Held = {
  readonly own: Hit["tendy"];
  readonly rows: readonly Row[];
  readonly window: Shown;
  readonly history: HistoryView;
  readonly above: AboveShown;
  /** How many reads this message has already had. */
  readonly reads: number;
};

const NEWER_WITH_IT = 25;

const has = (rows: readonly Row[], row: number): boolean =>
  rows.some((one) => one.n === row);

const readOnce = (
  { history, reads }: Held,
  most: number,
  at: Cursor,
): Bring => {
  if (history.loading) return { kind: "wait" };
  return reads >= most ? { kind: "lost" } : { kind: "read", at };
};

const bringOwn = (row: number, held: Held): Bring => {
  if (has(held.window.shown, row)) return { kind: "drawn" };
  const reveal = revealedTo(held.rows, row);
  return reveal === null
    ? readOnce(held, 1, { kind: "before", row: row + NEWER_WITH_IT })
    : { kind: "reveal", reveal };
};

// What a fork was forked from is drawn above its own first message, once that is loaded.
const bringAbove = (hit: Hit, held: Held): Bring => {
  const { rows, window, history, above } = held;
  if (window.start > 0)
    return { kind: "reveal", reveal: revealAt(rows, window.boundary, 0) };
  if (history.earlier)
    return readOnce(
      held,
      2,
      held.reads === 0
        ? { kind: "after", row: 0 }
        : { kind: "before", row: rows[0]?.n ?? 0 },
    );
  const part = above.parts.find((one) => one.starter === hit.tendy);
  if (part !== undefined && has(part.rows, hit.row)) return { kind: "drawn" };
  if (above.loading || !above.asked) return { kind: "wait" };
  return above.older === null ? { kind: "lost" } : { kind: "readAbove" };
};

/** The next thing to do until the message is drawn. */
export const nextToBring = (hit: Hit, held: Held): Bring =>
  hit.tendy === held.own ? bringOwn(hit.row, held) : bringAbove(hit, held);
