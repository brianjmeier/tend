import { limitThenWords, MODEL_FACT, untilWords, usageLimitWords, warningWords, type At, type Fact, type LimitShown } from "../../../../packages/protocol/src/index"

export type LimitMark = { readonly kind: "spent"; readonly words: string; readonly below: string; readonly title: string } | { readonly kind: "warning"; readonly words: string }

export type PrintLine = { readonly facts: readonly string[]; readonly mark: LimitMark | null }

export type Held = "held" | "free"

export const NO_PRINT_LINE: PrintLine = { facts: [], mark: null }

const factOf = (fact: Fact): string => `${fact.label} ${fact.value}`

const joined = (words: readonly string[]): string => words.filter((word) => word !== "").join(" · ")

const markOf = (limit: LimitShown, now: At, zone: string, held: Held): LimitMark => {
  if (limit.kind === "warning") return { kind: "warning", words: warningWords(limit.window, limit.utilization) }
  const waits = held === "held" && limit.then.kind === "held"
  return {
    kind: "spent",
    words: joined([limit.account, limit.limit, limit.frees === null || waits ? "" : untilWords({ kind: "at", at: limit.frees }, now, zone)]),
    below: joined([limit.reason ?? "", waits ? "" : limitThenWords(limit.then, now, zone)]),
    title: usageLimitWords({ account: limit.account, limit: limit.limit, reason: limit.reason, then: limit.then }, now, zone),
  }
}

export const printLineOf = (facts: readonly Fact[], limit: LimitShown | null, now: At, zone: string, held: Held): PrintLine => {
  const printed = facts.filter((fact) => fact.id !== MODEL_FACT)
  return { facts: printed.length === 0 ? [] : [printed.map(factOf).join(" · ")], mark: limit === null ? null : markOf(limit, now, zone, held) }
}
