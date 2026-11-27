import type { TendyId } from "../../../../packages/protocol/src/index"
import type { FaceState, TendyRowView } from "../../../../packages/view/src/index"
import { STATE_WORD, type DotState } from "../kit/primitives"

export type Fold = "leaf" | "open" | "folded"

export type ListedLine = { readonly kind: "tendy" | "helper"; readonly row: TendyRowView; readonly depth: number; readonly fold: Fold; readonly hides: readonly TendyRowView[] }

export type Folds = { readonly current: TendyId | null; readonly folds: ReadonlyMap<TendyId, boolean> }

export const URGENCY: readonly FaceState[] = ["needs", "working", "idle"]

const under = (rows: readonly TendyRowView[]): readonly TendyRowView[] => rows.flatMap((each) => [each, ...below(each)])

export const below = (row: TendyRowView): readonly TendyRowView[] => under([...row.started, ...row.helpers])

export const pressingAmong = (rows: readonly TendyRowView[]): FaceState => URGENCY.find((state) => rows.some((row) => row.state === state)) ?? "idle"

export const pressingIn = (row: TendyRowView): FaceState => pressingAmong([row, ...below(row)])

export const byPressing = (rows: readonly TendyRowView[]): readonly TendyRowView[] => [...rows].sort((left, right) => URGENCY.indexOf(pressingIn(left)) - URGENCY.indexOf(pressingIn(right)))

export const foldOf = (row: TendyRowView, folding: readonly TendyRowView[], { current, folds }: Folds): Fold => {
  if (folding.length === 0) return "leaf"
  const unasked = row.id !== current && !folding.some((each) => each.state === "needs" || each.id === current)
  return (folds.get(row.id) ?? unasked) ? "folded" : "open"
}

const helperLines = (row: TendyRowView, depth: number): readonly ListedLine[] => row.helpers.map((helper) => ({ kind: "helper", row: helper, depth, fold: "leaf", hides: [] }))

export const withHelpers = (row: TendyRowView, depth: number, unseen: readonly TendyRowView[], folds: Folds): readonly ListedLine[] => {
  const fold = foldOf(row, row.helpers, folds)
  const line: ListedLine = { kind: "tendy", row, depth, fold, hides: fold === "folded" ? [...unseen, ...row.helpers] : unseen }
  return fold === "open" ? [line, ...helperLines(row, depth + 1)] : [line]
}

export const gardenLines = (rows: readonly TendyRowView[], folds: Folds): readonly ListedLine[] =>
  byPressing(rows).flatMap((row) => {
    const folding = below(row)
    const fold = foldOf(row, folding, folds)
    const line: ListedLine = { kind: "tendy", row, depth: 0, fold, hides: fold === "folded" ? folding : [] }
    if (fold !== "open") return [line]
    return [line, ...byPressing(row.started).flatMap((started) => withHelpers(started, 1, under(started.started), folds)), ...helperLines(row, 1)]
  })

export const treeLines = (rows: readonly TendyRowView[], depth: number, folds: Folds): readonly ListedLine[] =>
  rows.flatMap((row) => {
    const folding = below(row)
    const fold = foldOf(row, folding, folds)
    const line: ListedLine = { kind: "tendy", row, depth, fold, hides: fold === "folded" ? folding : [] }
    return fold === "open" ? [line, ...treeLines(row.started, depth + 1, folds), ...helperLines(row, depth + 1)] : [line]
  })

export const startedLines = (rows: readonly TendyRowView[], depth: number, folds: Folds): readonly ListedLine[] =>
  rows.flatMap((row) => [...withHelpers(row, depth, [], folds), ...startedLines(row.started, depth + 1, folds)])

export const ROW_STATE: Readonly<Record<FaceState, DotState>> = { needs: "needs", working: "working", idle: "resting" }

export const stateWordsOf = (state: FaceState): string => STATE_WORD[ROW_STATE[state]]

export type Shown = {
  readonly words: string
  readonly state: FaceState
  readonly stateWords: string
  readonly marked: boolean
  readonly waiting: number
}

export const shownOf = ({ row, hides }: ListedLine, current: TendyId | null): Shown => {
  const asking = [row, ...hides].find((each) => each.state === "needs")
  const state = pressingAmong([row, ...hides])
  return {
    words: (asking ?? row).line,
    state,
    stateWords: stateWordsOf(state),
    marked: row.id === current || hides.some((each) => each.id === current),
    waiting: hides.filter((each) => each.state === "needs").length,
  }
}

export type Step = { readonly kind: "go"; readonly to: number } | { readonly kind: "fold"; readonly tendy: TendyId; readonly folded: boolean } | { readonly kind: "open" }

export const stepOf = (lines: readonly ListedLine[], at: number, key: string): Step | null => {
  const line = lines[at]!
  const go = (to: number): Step => ({ kind: "go", to: Math.min(lines.length - 1, Math.max(0, to)) })
  const into = (): Step | null => {
    if (line.fold === "leaf") return null
    return line.fold === "folded" ? { kind: "fold", tendy: line.row.id, folded: false } : go(at + 1)
  }
  const out = (): Step | null => {
    if (line.fold === "open") return { kind: "fold", tendy: line.row.id, folded: true }
    const parent = lines
      .slice(0, at)
      .map((each): number => each.depth)
      .lastIndexOf(line.depth - 1)
    return parent === -1 ? null : go(parent)
  }
  const steps = new Map<string, () => Step | null>([
    ["ArrowDown", () => go(at + 1)],
    ["ArrowUp", () => go(at - 1)],
    ["Home", () => go(0)],
    ["End", () => go(lines.length - 1)],
    ["ArrowRight", into],
    ["ArrowLeft", out],
    ["Enter", () => ({ kind: "open" })],
    [" ", () => ({ kind: "open" })],
  ])
  return steps.get(key)?.() ?? null
}
