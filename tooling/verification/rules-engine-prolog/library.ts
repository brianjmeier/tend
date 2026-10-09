import { join } from "node:path"
import { pathToFileURL } from "node:url"
import type { CapturedEvidence, Evidence } from "./evidence"

export type CheckExplanation = { name: string; reason: string; doesWait: boolean }
export type Why = {
  decision: Evidence["decision"]
  blockers: readonly CheckExplanation[]
  obligations: { owed: readonly string[]; assigned: readonly string[]; satisfied: readonly string[] }
}
export type AlternativeExplanation = {
  label: string
  decision: Evidence["decision"]
  clearedChecks: readonly CheckExplanation[]
  newBlockers: readonly CheckExplanation[]
  newlyOwed: readonly string[]
  noLongerOwed: readonly string[]
  owedNow: readonly string[]
  newlyAssigned: readonly string[]
  newlySatisfied: readonly string[]
}
export type Explanation = { why: Why; alternatives: readonly AlternativeExplanation[] }

type Runtime = { prolog: { load_string(source: string, filename: string): void; query(goal: string): { once(): unknown } } }
type Library = (options: { arguments: string[] }) => Promise<Runtime>

const encoded = (value: string): string => Buffer.from(value, "utf8").toString("base64url")
const atom = (value: string): string => `'${encoded(value)}'`

const standing = (items: Evidence["outstanding"]): string => `[${items.map(({ id, reason }) => `standing(${atom(id)},${atom(reason)})`).join(",")}]`
const snapshot = (evidence: Evidence): string => {
  const checks = evidence.checks.map(({ name, reason, passed, doesWait }) =>
    `check(${atom(name)},${atom(reason)},${passed ? "passed" : "failed"},${doesWait ? "wait" : "stop"})`).join(",")
  return `snapshot([${checks}],${standing(evidence.outstanding)},${standing(evidence.assigned)},${standing(evidence.satisfied)})`
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const result = (runtime: Runtime, goal: string, fields: readonly string[]): Record<string, string[]> => {
  const binding = runtime.prolog.query(goal).once()
  if (!object(binding) || !object(binding.Result)) throw new Error("Invalid explanation result")
  const parsed = binding.Result
  if (Object.keys(parsed).length !== fields.length || !fields.every((key) => Array.isArray(parsed[key]) && (parsed[key] as unknown[]).every((entry) => typeof entry === "string"))) throw new Error("Invalid explanation result")
  return parsed as Record<string, string[]>
}
const reasons = (items: Evidence["outstanding"], ids: readonly string[]): string[] => ids.map((id) => {
  const found = items.find((item) => encoded(item.id) === id)
  if (found === undefined) throw new Error("Invalid explanation result")
  return found.reason
})
const checks = (items: Evidence["checks"], names: readonly string[]): CheckExplanation[] => names.map((name) => {
  const found = items.find((item) => encoded(item.name) === name)
  if (found === undefined) throw new Error("Invalid explanation result")
  return { name: found.name, reason: found.reason, doesWait: found.doesWait }
})

export const explainWithLibrary = async (captured: CapturedEvidence, packagePath: string, program: string): Promise<Explanation> => {
  const module = await import(pathToFileURL(join(packagePath, "dist/index.js")).href) as { default: Library }
  const runtime = await module.default({ arguments: ["-q"] })
  runtime.prolog.load_string(program, "rules_engine_explanation.pl")
  const current = captured.current
  const initial = snapshot(current)
  const why = result(runtime, `why(${initial},Result)`, ["blockers", "owed", "assigned", "satisfied"])
  const alternatives = captured.alternatives.map(({ label, evidence }) => {
    const found = result(runtime, `alternatives(${initial},${snapshot(evidence)},Result)`, ["clearedChecks", "newBlockers", "newlyOwed", "noLongerOwed", "owedNow", "newlyAssigned", "newlySatisfied"])
    const baseStanding = [...current.outstanding, ...current.assigned, ...current.satisfied]
    const nextStanding = [...evidence.outstanding, ...evidence.assigned, ...evidence.satisfied]
    return {
      label, decision: evidence.decision,
      clearedChecks: checks(current.checks, found.clearedChecks!), newBlockers: checks(evidence.checks, found.newBlockers!),
      newlyOwed: reasons(nextStanding, found.newlyOwed!), noLongerOwed: reasons(baseStanding, found.noLongerOwed!),
      owedNow: reasons(evidence.outstanding, found.owedNow!), newlyAssigned: reasons(evidence.assigned, found.newlyAssigned!),
      newlySatisfied: reasons(evidence.satisfied, found.newlySatisfied!),
    }
  })
  return {
    why: {
      decision: current.decision,
      blockers: checks(current.checks, why.blockers!),
      obligations: { owed: reasons(current.outstanding, why.owed!), assigned: reasons(current.assigned, why.assigned!), satisfied: reasons(current.satisfied, why.satisfied!) },
    },
    alternatives,
  }
}
