import type { ObligationEvaluation } from "../../../examples/stations/brian/lib/rules-engine/ledger"
import type { SnapshotEvaluation } from "../../../examples/stations/brian/lib/rules-engine/rules"

type Evaluation = SnapshotEvaluation | ObligationEvaluation
export type ExplanationInput = {
  evaluation: Evaluation
  alternatives: readonly { label: string; evaluation: Evaluation }[]
}

export type Evidence = {
  decision: "start" | "refused" | "idle"
  checks: readonly { name: string; reason: string; doesWait: boolean; passed: boolean }[]
  outstanding: readonly { id: string; reason: string }[]
  assigned: readonly { id: string; reason: string }[]
  satisfied: readonly { id: string; reason: string }[]
}

export type Scenario = { label: string; evidence: Evidence }
export type CapturedEvidence = { current: Evidence; alternatives: readonly Scenario[] }

const MAX_INPUT = 65_536
const MAX_TEXT = 256
const MAX_CHECKS = 64
const MAX_STANDING = 128
const MAX_ALTERNATIVES = 8

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const keys = (value: Record<string, unknown>, expected: readonly string[]): boolean =>
  Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key))
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_TEXT && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)
const fail = (): never => { throw new Error("Invalid or overbound explanation evidence") }

const capture = (value: unknown): { evidence: Evidence; location: { route: string; scope: string; generation: number } | null } => {
  if (!object(value)) return fail()
  const snapshot = keys(value, ["decision", "checks"])
  if (!snapshot && !keys(value, ["route", "scope", "generation", "decision", "checks", "outstanding", "assigned", "satisfied", "suspended"])) return fail()
  if (!snapshot && value.suspended !== null && (!object(value.suspended) || !text(value.suspended.reason))) return fail()
  if (!snapshot && (!text(value.route) || !text(value.scope) || !Number.isSafeInteger(value.generation) || (value.generation as number) < 0)) return fail()
  if (!object(value.decision) || !["start", "refused", "idle"].includes(value.decision.kind as string)) return fail()
  const kind = value.decision.kind as Evidence["decision"]
  if (kind === "refused" ? !keys(value.decision, ["kind", "name", "reason", "doesWait"]) || !text(value.decision.name) || typeof value.decision.reason !== "string" || value.decision.reason.length > MAX_TEXT || typeof value.decision.doesWait !== "boolean" : !keys(value.decision, ["kind"])) return fail()
  if (!Array.isArray(value.checks) || value.checks.length > MAX_CHECKS) return fail()
  const checks = value.checks.map((check: unknown) => {
    if (!object(check) || !keys(check, ["name", "reason", "doesWait", "passed"]) || !text(check.name) || typeof check.reason !== "string" || check.reason.length > MAX_TEXT || typeof check.doesWait !== "boolean" || typeof check.passed !== "boolean") return fail()
    return { name: check.name, reason: check.reason, doesWait: check.doesWait, passed: check.passed }
  })
  if (new Set(checks.map((check) => check.name)).size !== checks.length) return fail()
  const refused = checks.find((check) => !check.passed)
  if (kind === "refused" ? refused === undefined || refused.name !== value.decision.name || refused.reason !== value.decision.reason || refused.doesWait !== value.decision.doesWait : refused !== undefined) return fail()
  const standing = (field: "outstanding" | "assigned" | "satisfied"): Evidence["outstanding"] => {
    const items = value[field]
    if (!Array.isArray(items) || items.length > MAX_STANDING) return fail()
    return items.map((item: unknown) => {
      if (!object(item) || !keys(item, ["id", "reason", "assignmentIds"]) || !text(item.reason) || !Array.isArray(item.assignmentIds) || item.assignmentIds.length > MAX_STANDING || !item.assignmentIds.every(text)) return fail()
      const id = object(item.id) && keys(item.id, ["mint"]) ? item.id.mint : item.id
      if (!text(id)) return fail()
      return { id, reason: item.reason }
    })
  }
  const outstanding = snapshot ? [] : standing("outstanding")
  const assigned = snapshot ? [] : standing("assigned")
  const satisfied = snapshot ? [] : standing("satisfied")
  if (outstanding.length + assigned.length + satisfied.length > MAX_STANDING) return fail()
  const ids = [...outstanding, ...assigned, ...satisfied].map((item) => item.id)
  if (new Set(ids).size !== ids.length || (kind === "idle" && (snapshot || outstanding.length !== 0)) || (!snapshot && kind === "start" && outstanding.length === 0)) return fail()
  const location = snapshot ? null : { route: value.route as string, scope: value.scope as string, generation: value.generation as number }
  return { location, evidence: { decision: kind, checks, outstanding, assigned, satisfied } }
}

export const decodeEvidence = (raw: string): CapturedEvidence => {
  if (Buffer.byteLength(raw, "utf8") > MAX_INPUT) return fail()
  let input: unknown
  try { input = JSON.parse(raw) } catch { return fail() }
  if (!object(input) || !keys(input, ["evaluation", "alternatives"]) || !Array.isArray(input.alternatives) || input.alternatives.length > MAX_ALTERNATIVES) return fail()
  const current = capture(input.evaluation)
  const alternatives = input.alternatives.map((value: unknown) => {
    if (!object(value) || !keys(value, ["label", "evaluation"]) || !text(value.label)) return fail()
    const captured = capture(value.evaluation)
    const sameLocation = current.location === null ? captured.location === null :
      captured.location !== null && captured.location.route === current.location.route &&
      captured.location.scope === current.location.scope && captured.location.generation === current.location.generation
    if (!sameLocation || captured.evidence.checks.length !== current.evidence.checks.length ||
        captured.evidence.checks.some((check, index) => check.name !== current.evidence.checks[index]!.name)) return fail()
    return { label: value.label, evidence: captured.evidence }
  })
  if (new Set(alternatives.map((item) => item.label)).size !== alternatives.length) return fail()
  return { current: current.evidence, alternatives }
}
