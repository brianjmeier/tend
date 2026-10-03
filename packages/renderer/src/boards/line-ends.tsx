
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


const pointList = (points: readonly BoardPoint[]): string => points.map((point) => `${point.x},${point.y}`).join(" ")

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


export type EndsChoice = BoardLineHead | "mixed"

export type EndsModel = {
  readonly from: EndsChoice
  readonly to: EndsChoice
  readonly dash: boolean | "mixed"
}

const oneOf = <T,>(values: readonly T[]): T | "mixed" => (values.every((value) => value === values[0]) ? values[0]! : "mixed")

export const endsModelOf = (lines: readonly BoardLineShape[]): EndsModel | undefined => {
  if (lines.length === 0) return undefined
  const heads = lines.map(lineHeadsOf)
  return {
    from: oneOf(heads.map((head) => head.from)),
    to: oneOf(heads.map((head) => head.to)),
    dash: oneOf(lines.map((line) => line.dash === true)),
  }
}

export const setEndsOps = (lines: readonly BoardLineShape[], fields: { fromHead?: BoardLineHead; toHead?: BoardLineHead; dash?: boolean }): BoardOp[] =>
  lines.map((line) => ({ op: "set", id: line.id, fields }))

export const swapEndsOps = (lines: readonly BoardLineShape[]): BoardOp[] =>
  lines.map((line) => {
    const heads = lineHeadsOf(line)
    return { op: "set", id: line.id, fields: { fromHead: heads.to, toHead: heads.from } }
  })

export const toggleDashOps = (lines: readonly BoardLineShape[], model: EndsModel): BoardOp[] =>
  setEndsOps(lines, { dash: model.dash !== true })


const HEAD_WORD: Readonly<Record<BoardLineHead, string>> = {
  none: "None",
  arrow: "Arrow",
  triangle: "Triangle",
  diamond: "Diamond",
  "filled-diamond": "Filled diamond",
}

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

export function EndsControl({
  model,
  touch = false,
  onFrom,
  onTo,
  onSwap,
  onDash,
}: {
  readonly model: EndsModel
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
