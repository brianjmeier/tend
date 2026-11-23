import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import type { TurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import type { Handed, Holding } from "../../../../packages/tend/src/holding"
import type { CallName, ToolkitId } from "../../../../packages/tend/src/ids"
import { nearest, owedBook, shown, type Owed, type Trouble } from "../../../../packages/tend/src/owing"
import { getTendy, type Roster } from "../../../../packages/tend/src/ports"
import type { World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"

export type OwingOptions = {
  readonly world: Pick<World, "clock">
  readonly turns: Pick<TurnEvents, "subscribe">
  readonly roster: () => Roster
  readonly holding: Holding
  readonly handedTo: (tendy: TendyId) => readonly Handed[]
  readonly remind: (tendy: TendyId, words: string) => Promise<Answer>
  readonly raise: (tendy: TendyId, trouble: Trouble) => Promise<Answer>
  readonly note: (tendy: TendyId, words: string) => Promise<void>
  readonly report: Report
}

export type Owing = {
  made(tendy: TendyId, call: string): void
  trouble(owner: TendyId, toolkit: ToolkitId, named: TendyId, trouble: Trouble): Promise<Answer>
  follow(signal: AbortSignal): Promise<void>
}

export const owing = ({ world, turns, roster, holding, handedTo, remind, raise, note, report }: OwingOptions): Owing => {
  const book = owedBook()
  const began = new Map<TendyId, readonly CallName[]>()

  const told = (due: Owed): Promise<Answer> => (due.kind === "remind" ? remind(due.tendy, due.words) : raise(due.tendy, due.trouble))

  const start = (tendy: TendyId): void => {
    const entry = getTendy(roster(), tendy)
    if (entry === null) return
    began.set(tendy, holding.holds(entry).owes)
  }

  const ended = (tendy: TendyId, event: Extract<TurnEvent, { readonly kind: "ended" }>): void => {
    const owedAtStart = began.get(tendy)
    began.delete(tendy)
    const entry = getTendy(roster(), tendy)
    if (entry === null) return book.forget(tendy)
    if (event.of !== "work" || event.how !== "itself" || owedAtStart === undefined) return
    const owes = holding.holds(entry).owes.filter((call) => owedAtStart.includes(call))
    for (const due of book.ended(entry, owes, world.clock.now())) {
      told(due)
        .then((answer) => {
          if (answer.kind === "refused") report(`telling ${tendy} of a call its work owes`, new Error(answer.refusal.why))
        })
        .catch((error: unknown) => report(`telling ${tendy} of a call its work owes`, error))
    }
  }

  return {
    made: book.made,
    trouble: (owner, toolkit, named, trouble) => shown(nearest(roster(), handedTo, owner, toolkit, named), trouble, { raise, note }),
    follow: async (signal) => {
      for await (const { tendy, event } of turns.subscribe(signal)) {
        if (event.kind === "started") start(tendy)
        if (event.kind === "ended") ended(tendy, event)
      }
    },
  }
}
