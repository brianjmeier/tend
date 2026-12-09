import type { Row } from "../../../../packages/protocol/src/index"

export type ToolKind = "read" | "edit" | "command" | "search" | "fetch" | "other"

const KINDS: Readonly<Record<string, ToolKind>> = {
  command: "command",
  Bash: "command",
  bash: "command",
  Read: "read",
  read: "read",
  Edit: "edit",
  MultiEdit: "edit",
  Write: "edit",
  NotebookEdit: "edit",
  edit: "edit",
  write: "edit",
  Grep: "search",
  Glob: "search",
  WebSearch: "search",
  grep: "search",
  find: "search",
  ls: "search",
  WebFetch: "fetch",
  fetch: "fetch",
}

export const kindOf = (tool: string): ToolKind => KINDS[tool] ?? "other"

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

const times = (count: number): string => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`)

const SAID: Readonly<Record<ToolKind, (count: number) => string>> = {
  read: (count) => `read ${counted(count, "file")}`,
  edit: (count) => `edited ${counted(count, "file")}`,
  command: (count) => `ran ${counted(count, "command")}`,
  search: (count) => `searched ${times(count)}`,
  fetch: (count) => `fetched ${counted(count, "page")}`,
  other: (count) => `used ${counted(count, "tool")}`,
}

export const groupWords = (kinds: readonly ToolKind[]): string => {
  const counts = new Map<ToolKind, number>()
  kinds.forEach((kind) => counts.set(kind, (counts.get(kind) ?? 0) + 1))
  const words = [...counts].map(([kind, count]) => SAID[kind](count)).join(", ")
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

export const FOLDS_FROM = 3

export type Drawn = { readonly kind: "row"; readonly row: Row } | { readonly kind: "calls"; readonly first: Row; readonly last: Row; readonly rows: readonly Row[] }

const drawnRun = (run: readonly Row[]): readonly Drawn[] => {
  const first = run[0]
  const last = run.at(-1)
  if (first === undefined || last === undefined) return []
  return run.length >= FOLDS_FROM ? [{ kind: "calls", first, last, rows: run }] : run.map((row) => ({ kind: "row", row }))
}

export const drawnOf = (rows: readonly Row[], folds: (row: Row) => boolean, gaps: readonly number[]): readonly Drawn[] => {
  const drawn: Drawn[] = []
  let run: Row[] = []
  rows.forEach((one) => {
    const last = run.at(-1)
    const joins = folds(one) && (last === undefined || (last.n + 1 === one.n && !gaps.includes(last.n)))
    if (!joins) {
      drawn.push(...drawnRun(run))
      run = []
    }
    if (folds(one)) run.push(one)
    else drawn.push({ kind: "row", row: one })
  })
  return [...drawn, ...drawnRun(run)]
}
