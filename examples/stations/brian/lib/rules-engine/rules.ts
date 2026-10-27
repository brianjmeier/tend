export type Holds<F, I = string> = (facts: F, input: I) => boolean
export type Skip<F> = { readonly reason: string; readonly when: (facts: F) => boolean }
export type Rule<F, I = string> = { readonly name: string; readonly reason: string; readonly holds: Holds<F, I>; readonly says: (facts: F) => string; readonly doesWait: boolean; readonly skip: Skip<F> | null }

export const rule = <F, I = string>(name: string, reason: string, holds: Holds<F, I>): Rule<F, I> => ({ name, reason, holds, says: () => reason, doesWait: false, skip: null })
export const wait = <F, I = string>(name: string, reason: string, holds: Holds<F, I>): Rule<F, I> => ({ ...rule(name, reason, holds), doesWait: true })

export type CheckEvidence = { name: string; reason: string; doesWait: boolean; passed: boolean; skipped: string | null }
export type SnapshotDecision = { kind: "start" } | { kind: "refused"; name: string; reason: string; doesWait: boolean }
export type SnapshotEvaluation = { decision: SnapshotDecision; checks: CheckEvidence[] }

export const evaluateSnapshot = <F, I>(checks: readonly Rule<F, I>[], facts: F, input: I): SnapshotEvaluation => {
  const evidence = checks.map(({ name, says, doesWait, holds, skip }) => {
    if (skip !== null && skip.when(facts)) return { name, reason: says(facts), doesWait, passed: true, skipped: skip.reason }
    return { name, reason: says(facts), doesWait, passed: holds(facts, input), skipped: null }
  })
  const refusal = evidence.find((entry) => !entry.passed)
  return {
    decision: refusal === undefined ? { kind: "start" } : { kind: "refused", name: refusal.name, reason: refusal.reason, doesWait: refusal.doesWait },
    checks: evidence,
  }
}

const PASSES: Rule<unknown> = rule("passes", "", () => true)

export const doesPass = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: I) => evaluateSnapshot(rules, subject, input).decision.kind === "start"
const refusals = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: I): Rule<F, I>[] => {
  const evidence = evaluateSnapshot(rules, subject, input).checks
  return rules.filter((_rule, index) => !evidence[index]!.passed)
}
export const stops = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: I): Rule<F, I>[] => refusals(rules, subject, input).filter((entry) => !entry.doesWait)
export const waits = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: I): Rule<F, I>[] => refusals(rules, subject, input).filter((entry) => entry.doesWait)
export const leadingRefusal = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: I): Rule<F, I> => {
  const first = evaluateSnapshot(rules, subject, input).checks.findIndex((entry) => !entry.passed)
  return first < 0 ? PASSES as Rule<F, I> : rules[first]!
}
export type Decision<F, I = string> = { kind: "start" } | { kind: "refused"; rule: Rule<F, I> }
export const decide = <F, I>(rules: readonly Rule<F, I>[], subject: F, input: NoInfer<I>): Decision<F, I> => {
  const first = evaluateSnapshot(rules, subject, input).checks.findIndex((entry) => !entry.passed)
  return first < 0 ? { kind: "start" } : { kind: "refused", rule: rules[first]! }
}
export const reasonsOf = <F, I>(rules: readonly Rule<F, I>[]) => rules.map((entry) => entry.reason).join(", ")

export const pick = <F, I, T extends { holds: Holds<F, I> }>(table: readonly T[], subject: F, input: I): T =>
  table.find((entry) => entry.holds(subject, input)) ?? table[table.length - 1]!
export const pickAll = <F, I, T extends { holds: Holds<F, I> }>(table: readonly T[], subject: F, input: I): T[] => table.filter((entry) => entry.holds(subject, input))
