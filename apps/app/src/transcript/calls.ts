import type { Row, TranscriptRow } from "../../../../packages/protocol/src/index"
import { drawsNothing, plainCall } from "./rows"

export type CallKind = "command" | "other"

export const kindOf = (tool: string): CallKind => (tool === "command" ? "command" : "other")

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

const SAID: Readonly<Record<CallKind, (count: number) => string>> = {
  command: (count) => `ran ${counted(count, "command")}`,
  other: (count) => `used ${counted(count, "tool")}`,
}

export const groupWords = (kinds: readonly CallKind[]): string => {
  const counts = new Map<CallKind, number>()
  kinds.forEach((kind) => counts.set(kind, (counts.get(kind) ?? 0) + 1))
  const words = [...counts].map(([kind, count]) => SAID[kind](count)).join(", ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

export type Call = Row & { readonly row: Extract<TranscriptRow, { readonly kind: "tool" }> }

const isCall = (one: Row): one is Call => plainCall(one.row)

type Drawn = { readonly kind: "row"; readonly row: Row } | { readonly kind: "calls"; readonly first: Call; readonly last: Row; readonly calls: readonly Call[] }

const FOLDS_FROM = 3

const drawnRun = (run: readonly Row[]): readonly Drawn[] => {
  const calls = run.filter(isCall)
  const first = calls[0]
  const last = run.at(-1)
  if (first === undefined || last === undefined || calls.length < FOLDS_FROM) return run.map((row) => ({ kind: "row", row }))
  return [{ kind: "calls", first, last, calls }]
}

export const drawnOf = (rows: readonly Row[], gaps: readonly number[]): readonly Drawn[] => {
  const drawn: Drawn[] = []
  let run: Row[] = []
  const flush = (): void => {
    drawn.push(...drawnRun(run))
    run = []
  }
  rows.forEach((one) => {
    const last = run.at(-1)
    const follows = last !== undefined && last.n + 1 === one.n && !gaps.includes(last.n)
    if (!follows) flush()
    if (isCall(one) || (follows && drawsNothing(one.row))) run.push(one)
    else {
      flush()
      drawn.push({ kind: "row", row: one })
    }
  })
  flush()
  return drawn
}
