/**
 * The ends of an arrow or a line on the person's screen (BD-58): the heads
 * drawn from the one drawer the agent's image draws from, and the island's
 * Ends control — the `from` head, the `to` head, a swap and a dash.
 *
 * What a choice does is the sheet's (`BoardCanvas.tsx` sends the patch);
 * here is the drawing, the control and the pure reading of a selection —
 * which head every selected line wears, or "mixed" when they differ. A
 * choice sets the whole selection in one patch, a `set` per shape, so it
 * is one undo step. A head set back to its default reaches the daemon as
 * the default's name and is removed there, never stored.
 */

import {
  BOARD_LINE_HEADS,
  type BoardLineHead,
  type BoardLineShape,
  type BoardPoint,
} from "../../../boards/src/board-geometry"
import { lineHeadsOf, type BoardLineDrawing } from "../../../boards/src/board-line-ends"
import { cx } from "../../../kit/src/cx"
import { FOCUS_RING } from "../../../kit/src/primitives"
import type { BoardOp } from "../../../tend/src/index"

/* ——— the drawing ——— */

const pointList = (points: readonly BoardPoint[]): string => points.map((point) => `${point.x},${point.y}`).join(" ")

/** The heads at a line's ends, in the line's own colour: an open head is
 *  a polyline, a hollow one a polygon filled with the paper (the sheet's
 *  surface, as a box is), a filled one a polygon in the stroke's colour.
 *  The `<g>` around it carries the stroke. */
export function LineHeads({ id, drawing, fill }: { readonly id: string; readonly drawing: BoardLineDrawing; readonly fill: string }) {
  return (
    <>
      {([["data-arrowhead", drawing.to], ["data-arrowtail", drawing.from]] as const).map(([end, head]) =>
        head === undefined ? null : head.closed ? (
          <polygon
            key={end}
            {...{ [end]: id }}
            data-head={head.kind}
            points={pointList(head.points)}
            className={head.fill === "paper" ? "fill-surface" : fill}
          />
        ) : (
          <polyline key={end} {...{ [end]: id }} data-head={head.kind} points={pointList(head.points)} className="fill-none" />
        ),
      )}
    </>
  )
}

/* ——— the selection's ends ——— */

/** One end of a selection: the head every selected line wears there, or
 *  "mixed" when they differ. */
export type EndsChoice = BoardLineHead | "mixed"

export type EndsModel = {
  readonly from: EndsChoice
  readonly to: EndsChoice
  readonly dash: boolean | "mixed"
}

const oneOf = <T,>(values: readonly T[]): T | "mixed" => (values.every((value) => value === values[0]) ? values[0]! : "mixed")

/** What the control shows for these lines; nothing when none is selected. */
export const endsModelOf = (lines: readonly BoardLineShape[]): EndsModel | undefined => {
  if (lines.length === 0) return undefined
  const heads = lines.map(lineHeadsOf)
  return {
    from: oneOf(heads.map((head) => head.from)),
    to: oneOf(heads.map((head) => head.to)),
    dash: oneOf(lines.map((line) => line.dash === true)),
  }
}

/** The one patch a choice makes: a `set` of the same fields on every
 *  selected line, so a mixed selection lands on one state together. */
export const setEndsOps = (lines: readonly BoardLineShape[], fields: { fromHead?: BoardLineHead; toHead?: BoardLineHead; dash?: boolean }): BoardOp[] =>
  lines.map((line) => ({ op: "set", id: line.id, fields }))

/** Each line's heads exchanged — its own two, so a selection of different
 *  lines swaps every one of them. */
export const swapEndsOps = (lines: readonly BoardLineShape[]): BoardOp[] =>
  lines.map((line) => {
    const heads = lineHeadsOf(line)
    return { op: "set", id: line.id, fields: { fromHead: heads.to, toHead: heads.from } }
  })

/** The dash toggled: on when any selected line is solid, off when all are dashed. */
export const toggleDashOps = (lines: readonly BoardLineShape[], model: EndsModel): BoardOp[] =>
  setEndsOps(lines, { dash: model.dash !== true })

/* ——— the control ——— */

const HEAD_WORD: Readonly<Record<BoardLineHead, string>> = {
  none: "None",
  arrow: "Arrow",
  triangle: "Triangle",
  diamond: "Diamond",
  "filled-diamond": "Filled diamond",
}

/** The island's keys. Under a finger (BD-20: 44 px hit areas) they grow to
 *  44 × 44: the sheet says when — its touch companion, which an iPad in
 *  landscape wears by its coarse pointer though its width reads as a desk. */
const KEY = cx("cursor-pointer rounded-chip border-0 px-[5px] py-[2px] font-mono text-fact", FOCUS_RING)
const FINGER = "min-h-11 min-w-11"
const SELECT = cx(KEY, "appearance-auto bg-transparent text-ink hover:bg-hover")

function EndSelect({ label, choice, touch, onPick }: { readonly label: string; readonly choice: EndsChoice; readonly touch: boolean; readonly onPick: (head: BoardLineHead) => void }) {
  return (
    <select aria-label={label} className={cx(SELECT, touch && FINGER)} value={choice === "mixed" ? "" : choice} onChange={(event) => onPick(event.target.value as BoardLineHead)}>
      {choice === "mixed" ? <option value="" disabled>Mixed</option> : null}
      {BOARD_LINE_HEADS.map((head) => (
        <option key={head} value={head}>
          {HEAD_WORD[head]}
        </option>
      ))}
    </select>
  )
}

/** The Ends control: `from` · swap · `to` · Dash. One component, in the
 *  selection island whenever an arrow or a line is selected. */
export function EndsControl({
  model,
  touch = false,
  onFrom,
  onTo,
  onSwap,
  onDash,
}: {
  readonly model: EndsModel
  /** A finger reads this sheet: the keys take 44 px hit areas. */
  readonly touch?: boolean
  readonly onFrom: (head: BoardLineHead) => void
  readonly onTo: (head: BoardLineHead) => void
  readonly onSwap: () => void
  readonly onDash: () => void
}) {
  return (
    <span role="group" aria-label="Ends" className="flex items-center gap-[2px]">
      <EndSelect label="From end" choice={model.from} touch={touch} onPick={onFrom} />
      <button type="button" aria-label="Swap ends" className={cx(KEY, touch && FINGER, "bg-transparent text-muted hover:bg-hover")} onClick={onSwap}>
        ⇄
      </button>
      <EndSelect label="To end" choice={model.to} touch={touch} onPick={onTo} />
      <button
        type="button"
        aria-label="Dash"
        aria-pressed={model.dash === "mixed" ? "mixed" : model.dash}
        className={cx(KEY, touch && FINGER, model.dash === true ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover")}
        onClick={onDash}
      >
        Dash
      </button>
    </span>
  )
}
