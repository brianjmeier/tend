import { useState } from "react";

import type {
  GridLine,
  Piece,
  PressedOn,
  PressShown,
} from "../../../../../packages/view/src/index";
import { cx } from "../../kit/icons";
import { PressCard, PressRow } from "../../kit/press-card";
import { DrawnLeaf } from "./drawn";
import { GlyphPress } from "../../kit/glyph-press";

function Line({
  line,
  on,
  depth,
}: {
  readonly line: GridLine;
  readonly on: PressedOn;
  readonly depth: number;
}) {
  const [menu, setMenu] = useState(false);
  return (
    <div
      data-line={line.header}
      className="flex min-w-0 flex-col gap-2 border-t border-line py-2"
    >
      <div className="flex min-w-0 items-start gap-2">
        <div
          data-cells=""
          className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-1 text-ui"
        >
          <b className="max-w-full font-medium text-ink [overflow-wrap:anywhere]">
            {line.header}
          </b>
          {[line.beside, ...line.cells]
            .filter((cell) => cell.length > 0)
            .map((cell, index) => (
              <div key={index} className={FLOW}>
                <Pieces pieces={cell} on={on} depth={depth} />
              </div>
            ))}
        </div>
        {line.menu.length === 0 ? null : (
          <GlyphPress
            mark={null}
            glyph="dots"
            words={
              menu
                ? `Hide what else ${line.header} can do`
                : `What else ${line.header} can do`
            }
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={() => setMenu(!menu)}
          />
        )}
      </div>
      <LinePresses
        presses={[
          ...(line.press === null ? [] : [line.press]),
          ...(menu ? line.menu : []),
        ]}
        on={on}
      />
    </div>
  );
}

function LinePresses({
  presses,
  on,
}: {
  readonly presses: readonly PressShown[];
  readonly on: PressedOn;
}) {
  if (presses.length === 0) return null;
  if (presses.every((press) => press.runs.shown === "folded"))
    return <PressRow presses={presses} on={on} />;
  return (
    <>
      {presses.map((press) => (
        <PressCard key={press.at} press={press} on={on} />
      ))}
    </>
  );
}

function Grid({
  piece,
  on,
  depth,
}: {
  readonly piece: Extract<Piece, { readonly kind: "grid" }>;
  readonly on: PressedOn;
  readonly depth: number;
}) {
  return (
    <div data-grid="" className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-1">
        {piece.heads.map((head, index) => (
          <div key={index} className={FLOW}>
            <span className="text-meta font-semibold text-muted">
              {head.label}
            </span>
            <Pieces pieces={head.beside} on={on} depth={depth} />
          </div>
        ))}
      </div>
      {piece.lines.map((line, at) => (
        <Line key={at} line={line} on={on} depth={depth} />
      ))}
    </div>
  );
}

const CARD_GROUNDS = ["bg-surface", "bg-paper-deep"] as const;

const FLOW = "flex min-w-0 max-w-full flex-col gap-2";

function Pieces({
  pieces,
  on,
  depth,
}: {
  readonly pieces: readonly Piece[];
  readonly on: PressedOn;
  readonly depth: number;
}) {
  return (
    <>
      {pieces.map((piece, index) => (
        <PieceShown key={index} piece={piece} on={on} depth={depth} />
      ))}
    </>
  );
}

function PieceShown({
  piece,
  on,
  depth,
}: {
  readonly piece: Piece;
  readonly on: PressedOn;
  readonly depth: number;
}) {
  switch (piece.kind) {
    case "press":
      return <PressCard press={piece.press} on={on} />;
    case "presses":
      return <PressRow presses={piece.presses} on={on} />;
    case "grid":
      return <Grid piece={piece} on={on} depth={depth} />;
    case "card":
      return (
        <div
          data-card=""
          className={cx(
            FLOW,
            "rounded-card border border-line p-3",
            CARD_GROUNDS[depth % CARD_GROUNDS.length],
          )}
        >
          <Pieces pieces={piece.pieces} on={on} depth={depth + 1} />
        </div>
      );
    case "row":
      return (
        <div
          data-row=""
          className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2"
        >
          {piece.items.map((item, index) => (
            <div key={index} className={FLOW}>
              <Pieces pieces={item} on={on} depth={depth} />
            </div>
          ))}
        </div>
      );
    case "list":
      return (
        <ul className="m-0 list-disc space-y-1 pl-[22px]">
          {piece.items.map((item, index) => (
            <li key={index} className="min-w-0">
              <div className={FLOW}>
                <Pieces pieces={item} on={on} depth={depth} />
              </div>
            </li>
          ))}
        </ul>
      );
    default:
      return <DrawnLeaf leaf={piece} />;
  }
}

export function DrawnPieces({
  by,
  pieces,
  on,
}: {
  readonly by: string;
  readonly pieces: readonly Piece[];
  readonly on: PressedOn;
}) {
  return (
    <div
      data-drawn={by}
      className="flex min-h-[160px] flex-col gap-2 text-prose text-ink"
    >
      <Pieces pieces={pieces} on={on} depth={0} />
    </div>
  );
}
