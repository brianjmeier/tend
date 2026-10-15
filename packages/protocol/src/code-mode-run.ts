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
  [...new Set(tools)].map(tool => ({ tool, count: tools.filter(name => name === tool).length }))

type Json = Record<string, unknown>
const recordOf = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null
const isString = (value: unknown): value is string => typeof value === "string"

const outcomeOf = (value: unknown): CodeModeOutcome | null => {
  const outcome = recordOf(value)
  if (outcome?.kind === "running") return { kind: "running" }
  if (outcome?.kind === "returned" && isString(outcome.text)) return { kind: "returned", text: outcome.text }
  if (outcome?.kind === "failed" && isString(outcome.reason)) return { kind: "failed", reason: outcome.reason }
  return null
}

const isCountedCall = (value: unknown): value is CountedCall => {
  const call = recordOf(value)
  return call !== null && isString(call.tool) && typeof call.count === "number"
}

/** The run a tool part's detail carries, or null when it carries none. */
export const codeModeRunOf = (detail: unknown): CodeModeRun | null => {
  const run = recordOf(recordOf(detail)?.codeMode)
  if (run === null) return null
  const outcome = outcomeOf(run.outcome)
  const { logs, calls, elapsedMs } = run
  if (outcome === null || !Array.isArray(logs) || !logs.every(isString) || !Array.isArray(calls) || !calls.every(isCountedCall)) return null
  if (elapsedMs !== null && typeof elapsedMs !== "number") return null
  return { outcome, logs, calls: calls.map(({ tool, count }) => ({ tool, count })), elapsedMs }
}
