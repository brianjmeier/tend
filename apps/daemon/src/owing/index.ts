import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import type { TurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import type { Handed, Holding } from "../../../../packages/tend/src/holding"
import type { CallName, ToolkitId } from "../../../../packages/tend/src/ids"
import { nearest, owedAfter, shown, type Missed, type Named, type Owed, type Trouble } from "../../../../packages/tend/src/owing"
import { getTendy, type Roster } from "../../../../packages/tend/src/ports"
import type { World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"

export type OwingOptions = {
  readonly world: Pick<World, "clock">
  readonly turns: Pick<TurnEvents, "subscribe">
  readonly roster: () => Roster
  readonly holding: Holding
  readonly handedTo: (tendy: TendyId) => readonly Handed[]
  readonly missed: (tendy: TendyId) => readonly Missed[]
  readonly keepMissed: (tendy: TendyId, missed: readonly Missed[]) => Promise<void>
  readonly remind: (tendy: TendyId, words: string) => Promise<Answer>
  readonly raise: (tendy: TendyId, trouble: Trouble) => Promise<Answer>
  readonly note: (tendy: TendyId, words: string) => Promise<void>
  readonly report: Report
}

export type Owing = {
  made(tendy: TendyId, call: string): void
  trouble(owner: TendyId, toolkit: ToolkitId, named: Named, trouble: Trouble): Promise<Answer>
  follow(signal: AbortSignal): Promise<void>
}

const sameMissed = (one: readonly Missed[], other: readonly Missed[]): boolean =>
  one.length === other.length && one.every((each, at) => each.call === other[at]?.call && each.missed === other[at]?.missed)

export const owing = ({ world, turns, roster, holding, handedTo, missed, keepMissed, remind, raise, note, report }: OwingOptions): Owing => {
  const made = new Map<TendyId, readonly string[]>()
  const began = new Map<TendyId, readonly CallName[]>()

  const told = (due: Owed): Promise<Answer> => (due.kind === "remind" ? remind(due.tendy, due.words) : raise(due.tendy, due.trouble))

  const start = (tendy: TendyId): void => {
    const entry = getTendy(roster(), tendy)
    if (entry === null) return
    began.set(tendy, holding.holds(entry).owes)
  }

  const ended = async (tendy: TendyId, event: Extract<TurnEvent, { readonly kind: "ended" }>): Promise<void> => {
    const owedAtStart = began.get(tendy)
    began.delete(tendy)
    const entry = getTendy(roster(), tendy)
    if (entry === null) {
      made.delete(tendy)
      return
    }
    if (event.of !== "work" || event.how !== "itself" || owedAtStart === undefined) return
    const held = holding.holds(entry).owes
    const was = missed(tendy)
    const after = owedAfter(entry, held.filter((call) => owedAtStart.includes(call)), held, made.get(tendy) ?? [], was, world.clock.now())
    made.delete(tendy)
    if (!sameMissed(was, after.missed)) await keepMissed(tendy, after.missed)
    for (const due of after.due) {
      told(due)
        .then((answer) => {
          if (answer.kind === "refused" && answer.refusal.kind.kind !== "gone") report(`telling ${tendy} of a call its work owes`, new Error(answer.refusal.why))
        })
        .catch((error: unknown) => report(`telling ${tendy} of a call its work owes`, error))
    }
  }

  return {
    made: (tendy, call) => {
      made.set(tendy, [...(made.get(tendy) ?? []), call])
    },
    trouble: (owner, toolkit, named, trouble) => shown(nearest(roster(), handedTo, owner, toolkit, named), trouble, { raise, note }),
    follow: async (signal) => {
      for await (const { tendy, event } of turns.subscribe(signal)) {
        if (event.kind === "started") start(tendy)
        if (event.kind === "ended") await ended(tendy, event).catch((error: unknown) => report(`counting ${tendy}'s turn against the calls its work owes`, error))
      }
    },
  }
}
