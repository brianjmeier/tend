import type { Answer, Ask, TendyId } from "../../protocol/src/index"
import { stampOf } from "../../world/src/index"
import { doneAll, refused } from "./answers"
import type { CallName, ToolkitId } from "./ids"
import type { Handed } from "./holding"
import { getTendy, type Roster, type RosterEntry } from "./ports"

export type Trouble = Pick<Ask, "context" | "questions" | "wait" | "answerBy" | "field">


export const owedReminder = (call: CallName): string => `Your turn ended without a call to ${call}, which the work you hold owes. Call ${call} once that work is done.`

export const owedContext = (name: string, call: CallName): string => `${name}'s turns end without a call to ${call}, which the work it holds owes, and a reminder did not change that.`

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

export const owedTrouble = (name: string, call: CallName, now: number): Trouble => ({
  context: owedContext(name, call),
  questions: [
    {
      question: `What should ${name} do?`,
      options: [
        { label: "Finish the work", consequence: `${name} finishes the work and calls ${call}.`, lean: true, whole: null },
        { label: "Say what is in the way", consequence: `${name} tells you what keeps it from calling ${call}.`, lean: false, whole: null },
      ],
      several: false,
      ownWords: "shown",
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

export const troubleRow = (trouble: Trouble): string => [`Nobody is left to ask: ${trouble.context}`, ...trouble.questions.map((one) => one.question)].join(" ")

export type Owed = { readonly kind: "remind"; readonly tendy: TendyId; readonly words: string } | { readonly kind: "ask"; readonly tendy: TendyId; readonly trouble: Trouble }

export type OwedBook = {
  made(tendy: TendyId, call: string): void
  ended(entry: RosterEntry, owes: readonly CallName[], now: number): readonly Owed[]
  forget(tendy: TendyId): void
}

export const owedBook = (): OwedBook => {
  const made = new Map<TendyId, readonly string[]>()
  const missed = new Map<TendyId, ReadonlyMap<CallName, number>>()
  const dueOf = (entry: RosterEntry, call: CallName, misses: number, now: number): readonly Owed[] => {
    if (misses === 1) return [{ kind: "remind", tendy: entry.id, words: owedReminder(call) }]
    if (misses === 2) return [{ kind: "ask", tendy: entry.id, trouble: owedTrouble(entry.name, call, now) }]
    return []
  }
  return {
    made: (tendy, call) => {
      made.set(tendy, [...(made.get(tendy) ?? []), call])
    },
    ended: (entry, owes, now) => {
      const calls = made.get(entry.id) ?? []
      const before = missed.get(entry.id) ?? new Map<CallName, number>()
      const after = new Map(owes.map((call) => [call, calls.includes(call) ? 0 : (before.get(call) ?? 0) + 1]))
      made.delete(entry.id)
      missed.set(entry.id, after)
      return owes.flatMap((call) => dueOf(entry, call, after.get(call) ?? 0, now))
    },
    forget: (tendy) => {
      made.delete(tendy)
      missed.delete(tendy)
    },
  }
}

export type Nearest = { readonly kind: "tendy"; readonly tendy: TendyId } | { readonly kind: "board"; readonly on: TendyId } | { readonly kind: "refused"; readonly answer: Answer }

export const nearest = (roster: Roster, handedTo: (tendy: TendyId) => readonly Handed[], owner: TendyId, toolkit: ToolkitId, named: TendyId): Nearest => {
  const holders = roster.entries.filter((entry) => handedTo(entry.id).some((one) => one.toolkit === toolkit && one.by === owner)).map((entry) => entry.id)
  const live = getTendy(roster, named)
  if (live !== null && (named === owner || holders.includes(named))) return { kind: "tendy", tendy: named }
  if (live !== null) return { kind: "refused", answer: refused("denied", `${live.name} holds no part of ${toolkit} handed by the Tendy its code acts as: trouble goes to that Tendy or to one holding a part it handed`) }
  const next = holders[0]
  return next === undefined ? { kind: "board", on: owner } : { kind: "tendy", tendy: next }
}

export type Showing = {
  raise(tendy: TendyId, trouble: Trouble): Promise<Answer>
  note(tendy: TendyId, words: string): Promise<void>
}

export const shown = async (near: Nearest, trouble: Trouble, showing: Showing): Promise<Answer> => {
  if (near.kind === "refused") return near.answer
  if (near.kind === "board") {
    await showing.note(near.on, troubleRow(trouble))
    return doneAll({ shownAs: "a row on the board", on: near.on })
  }
  const raised = await showing.raise(near.tendy, trouble)
  return raised.kind === "refused" ? raised : doneAll({ shownAs: "a question", on: near.tendy })
}
