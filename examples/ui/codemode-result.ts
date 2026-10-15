export type CodemodeResult = {
  readonly failed: boolean
  readonly wallTime: string | null
  readonly output: string
}

const STATUS = /^Script (completed|failed|errored|error|timed out|aborted|cancelled)\b/i
const WALL_TIME = /^Wall time:?\s*(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?)\s*$/i
const OUTPUT = /^Output:[ \t]?/

export const readCodemodeResult = (text: string): CodemodeResult => {
  const lines = text.split("\n")
  const status = STATUS.exec(lines[0] ?? "")
  const afterStatus = status === null ? 0 : 1
  const wall = WALL_TIME.exec(lines[afterStatus] ?? "")
  const afterWall = wall === null ? afterStatus : afterStatus + 1
  const marked = OUTPUT.test(lines[afterWall] ?? "")
  const rest = lines.slice(afterWall)
  const inline = marked ? rest[0]!.replace(OUTPUT, "") : ""
  const output = marked ? [...(inline === "" ? [] : [inline]), ...rest.slice(1)].join("\n") : rest.join("\n")
  return {
    failed: status !== null && status[1]!.toLowerCase() !== "completed",
    wallTime: wall === null ? null : `${wall[1]}${wall[2]!.toLowerCase().startsWith("m") ? "ms" : "s"}`,
    output: output.trim() === "" ? "" : output,
  }
}

export type CountedCall = {
  readonly tool: string
  readonly count: number
}

export type Json = Record<string, unknown>
export const record = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null
const isString = (value: unknown): value is string => typeof value === "string"

const countedCallOf = (value: unknown): CountedCall[] => {
  const call = record(value)
  return call !== null && isString(call.tool) && typeof call.count === "number" ? [{ tool: call.tool, count: call.count }] : []
}

const countedByName = (names: readonly string[]): CountedCall[] =>
  [...new Set(names)].map(tool => ({ tool, count: names.filter(name => name === tool).length }))

const nameOf = (value: unknown): string[] => {
  const name = record(value)?.name
  return isString(name) ? [name] : []
}

export const readCodemodeCalls = (details: unknown): readonly CountedCall[] => {
  const codeMode = record(record(details)?.codeMode)
  if (codeMode !== null && Array.isArray(codeMode.calls)) return codeMode.calls.flatMap(countedCallOf)
  const nested = record(record(details)?.nestedCalls)
  return nested !== null && Array.isArray(nested.calls) ? countedByName(nested.calls.flatMap(nameOf)) : []
}

export const readCodemodeOutcome = (details: unknown): CodemodeResult | null => {
  const codeMode = record(record(details)?.codeMode)
  const outcome = record(codeMode?.outcome)
  const isFailed = outcome?.kind === "failed"
  const head = isFailed ? outcome?.reason : outcome?.text
  if (!isString(head)) return null
  const logs = Array.isArray(codeMode?.logs) ? codeMode.logs.filter(isString) : []
  return { failed: isFailed, wallTime: null, output: [...logs, head].join("\n") }
}
