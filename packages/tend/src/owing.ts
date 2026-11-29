import type { Answer, Raising, TendyId } from "../../protocol/src/index"
import { stampOf } from "../../world/src/index"
import { doneAll, refused } from "./answers"
import type { CallName, ToolkitId } from "./ids"
import type { Handed } from "./holding"
import { getTendy, type Roster, type RosterEntry } from "./ports"

export type Trouble = Raising


export const owedReminder = (call: CallName): string => `Your turn ended without a call to ${call}, which the work you hold owes. Call ${call} once that work is done.`

export const owedContext = (name: string, call: CallName): string => `${name}'s turns end without a call to ${call}, which the work it holds owes, and a reminder did not change that.`

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

export const owedTrouble = (name: string, call: CallName, now: number): Trouble => ({
  key: `owes-${call}`,
  holdsUp: `the work ${name} holds, which owes a call to ${call}`,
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
  argument: { kind: "none" },
  field: { kind: "choice" },
})

export const troubleRow = (trouble: Trouble): string => [`Nobody is left to ask: ${trouble.context}`, ...trouble.questions.map((one) => one.question)].join(" ")

export type Owed = { readonly kind: "remind"; readonly tendy: TendyId; readonly words: string } | { readonly kind: "ask"; readonly tendy: TendyId; readonly trouble: Trouble }

export type Missed = { readonly call: CallName; readonly missed: number }

export type OwedAfter = { readonly missed: readonly Missed[]; readonly due: readonly Owed[] }

const dueOf = (entry: RosterEntry, call: CallName, misses: number, now: number): readonly Owed[] => {
  if (misses === 1) return [{ kind: "remind", tendy: entry.id, words: owedReminder(call) }]
  if (misses === 2) return [{ kind: "ask", tendy: entry.id, trouble: owedTrouble(entry.name, call, now) }]
  return []
}

export const owedAfter = (entry: RosterEntry, counted: readonly CallName[], held: readonly CallName[], made: readonly string[], before: readonly Missed[], now: number): OwedAfter => {
  const was = (call: CallName): number => before.find((one) => one.call === call)?.missed ?? 0
  const after = (call: CallName): number => {
    if (!counted.includes(call)) return was(call)
    return made.includes(call) ? 0 : was(call) + 1
  }
  const missed = held.map((call): Missed => ({ call, missed: after(call) })).filter((one) => one.missed > 0)
  const missedNow = (call: CallName): number => missed.find((one) => one.call === call)?.missed ?? 0
  return { missed, due: counted.filter((call) => !made.includes(call)).flatMap((call) => dueOf(entry, call, missedNow(call), now)) }
}

export type Nearest = { readonly kind: "tendy"; readonly tendy: TendyId } | { readonly kind: "board"; readonly on: TendyId } | { readonly kind: "refused"; readonly answer: Answer }

export type Named = readonly [TendyId, ...TendyId[]]

export const nearest = (roster: Roster, handedTo: (tendy: TendyId) => readonly Handed[], owner: TendyId, toolkit: ToolkitId, named: Named): Nearest => {
  if (named.length === 0) return { kind: "refused", answer: refused("invalid", "trouble names the Tendies to show it to, nearest first: name at least one") }
  const alive = named.flatMap((tendy) => {
    const entry = getTendy(roster, tendy)
    return entry === null ? [] : [entry]
  })[0]
  if (alive === undefined) return { kind: "board", on: owner }
  if (alive.id === owner || handedTo(alive.id).some((one) => one.toolkit === toolkit && one.by === owner)) return { kind: "tendy", tendy: alive.id }
  return { kind: "refused", answer: refused("denied", `${alive.name} holds no part of ${toolkit} handed by the Tendy its code acts as: trouble goes to that Tendy or to one holding a part it handed`) }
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
