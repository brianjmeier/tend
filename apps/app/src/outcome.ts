import { isRefused, isWaits, type Call, type Refused, type Waits } from "../../../packages/client/src/index"
import type { Answer, Pickable } from "../../../packages/protocol/src/index"
import { waitsWords } from "../../../packages/view/src/waiting"
import { refusalShown } from "../../../packages/view/src/offered"
import type { Notice } from "./kit/refusal"
import type { Picks, Recents } from "./kit/route-picker"

export type Outcome<A> =
  | { readonly kind: "answer"; readonly answer: A }
  | { readonly kind: "refused"; readonly cause: string; readonly why: string }
  | { readonly kind: "waits"; readonly call: string; readonly machine: string; readonly waitsFor: string; readonly why: string }

export const outcomeOf = <A>(called: A | Refused | Waits): Outcome<A> => {
  if (isRefused(called)) return { kind: "refused", cause: called.kind, why: refusalShown(called.kind, called.why) }
  if (isWaits(called)) {
    const waitsFor = `the link to ${called.machine}`
    return { kind: "waits", call: called.id, machine: called.machine, waitsFor, why: `It waits for ${waitsFor}.` }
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

export const toldOf = (called: Answer | Refused | Waits, what: string): Notice | null => {
  if (isWaits(called)) return { words: `${waitsWords(what, called.machine)}.`, tone: "info" }
  const why = noticeOf(called)
  return why === null ? null : { words: why, tone: "error" }
}

export const picksOf = (called: Pickable | Refused | Waits): Picks => {
  const outcome = outcomeOf(called)
  return outcome.kind === "answer" ? { kind: "read", pickable: outcome.answer } : { kind: "refused", why: outcome.why }
}

export const recentsOf = (call: Call): Recents => ({
  read: async () => {
    const read = outcomeOf(await call("models.recents", {}))
    return read.kind === "answer" ? read.answer : []
  },
  note: (model) => void call("models.recent", model).catch(() => null),
})
