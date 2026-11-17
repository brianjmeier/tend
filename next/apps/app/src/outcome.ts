import { isRefused, isWaits, type Refused, type Waits } from "../../../packages/client/src/index"
import type { Answer } from "../../../packages/protocol/src/index"

export type Outcome<A> =
  | { readonly kind: "answer"; readonly answer: A }
  | { readonly kind: "refused"; readonly cause: string; readonly why: string }
  | { readonly kind: "waits"; readonly waitsFor: string; readonly why: string }

export const outcomeOf = <A>(called: A | Refused | Waits): Outcome<A> => {
  if (isRefused(called)) return { kind: "refused", cause: called.kind, why: called.why }
  if (isWaits(called)) {
    const waitsFor = `the link to ${called.machine}`
    return { kind: "waits", waitsFor, why: `It waits for ${waitsFor}.` }
  }
  return { kind: "answer", answer: called as A }
}

export const waitsForOf = (outcome: Outcome<Answer>): string | null => {
  if (outcome.kind === "waits") return outcome.waitsFor
  return outcome.kind === "answer" && outcome.answer.kind === "queued" ? outcome.answer.condition.waitsFor : null
}

export const noticeOf = (called: Answer | Refused | Waits): string | null => {
  const outcome = outcomeOf(called)
  if (outcome.kind === "refused") return outcome.why
  if (outcome.kind === "answer" && outcome.answer.kind === "refused") return outcome.answer.refusal.why
  const waitsFor = waitsForOf(outcome)
  return waitsFor === null ? null : `It waits for ${waitsFor}.`
}
