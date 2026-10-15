import { isRecord } from "./wire-vocabulary"

/** A code mode run as a program's transport reads it onto its tool part's
 *  `detail.codeMode`, whichever program ran it: still running, or what the
 *  program returned or why it failed; its log lines; the calls it made,
 *  counted by tool; and how long it took when the program said. */
export type CodeModeRun = {
  readonly outcome: CodeModeOutcome
  readonly logs: readonly string[]
  readonly calls: readonly CountedCall[]
  readonly elapsedMs: number | null
}

export type CodeModeOutcome =
  | { readonly kind: "running" }
  | { readonly kind: "returned"; readonly text: string }
  | { readonly kind: "failed"; readonly reason: string }

export type CountedCall = { readonly tool: string; readonly count: number }

export const CODE_MODE_RUNNING: CodeModeRun = Object.freeze({
  outcome: Object.freeze({ kind: "running" as const }),
  logs: Object.freeze([]),
  calls: Object.freeze([]),
  elapsedMs: null,
})

export const countedCallsOf = (tools: readonly string[]): CountedCall[] =>
  [...tools.reduce((counts, tool) => counts.set(tool, (counts.get(tool) ?? 0) + 1), new Map<string, number>())].map(([tool, count]) => ({ tool, count }))

const isString = (value: unknown): value is string => typeof value === "string"

const outcomeOf = (outcome: unknown): CodeModeOutcome | null => {
  if (!isRecord(outcome)) return null
  if (outcome.kind === "running") return { kind: "running" }
  if (outcome.kind === "returned" && isString(outcome.text)) return { kind: "returned", text: outcome.text }
  if (outcome.kind === "failed" && isString(outcome.reason)) return { kind: "failed", reason: outcome.reason }
  return null
}

const isCountedCall = (call: unknown): call is CountedCall =>
  isRecord(call) && isString(call.tool) && typeof call.count === "number"

/** The run a tool part's detail carries, or null when it carries none. */
export const codeModeRunOf = (detail: unknown): CodeModeRun | null => {
  const run = isRecord(detail) ? detail.codeMode : undefined
  if (!isRecord(run)) return null
  const outcome = outcomeOf(run.outcome)
  const { logs, calls, elapsedMs } = run
  if (outcome === null || !Array.isArray(logs) || !logs.every(isString) || !Array.isArray(calls) || !calls.every(isCountedCall)) return null
  if (elapsedMs !== null && typeof elapsedMs !== "number") return null
  return { outcome, logs, calls: calls.map(({ tool, count }) => ({ tool, count })), elapsedMs }
}
