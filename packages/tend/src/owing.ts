import type { Raising, TendyId } from "../../protocol/src/index"
import { stampOf } from "../../world/src/index"
import type { CallName } from "./ids"
import type { RosterEntry } from "./ports"

export type Trouble = Omit<Raising, "argument">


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
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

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
