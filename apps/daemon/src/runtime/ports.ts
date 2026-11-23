import { callsOf, holding, type Handed, type Holding, type KeptCarry } from "../../../../packages/tend/src/holding"
import type { CallName } from "../../../../packages/tend/src/ids"
import { ambiguousTendy, findTendy, getTendy, type Roster, type RosterEntry, type TendyLookup } from "../../../../packages/tend/src/ports"
import { toolkitsPicked, type Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { Pulse } from "../serve/pulse"

export const codeHolding = (registry: () => Registry, carried: (entry: RosterEntry) => readonly KeptCarry[], handedTo: (entry: RosterEntry) => readonly Handed[]): Holding =>
  holding(registry, carried, handedTo)

export const callsPicked = (registry: Registry): readonly CallName[] =>
  toolkitsPicked(registry).flatMap((id) => {
    const toolkit = registry.toolkit(id)
    return toolkit === null ? [] : callsOf(toolkit)
  })

export const rosterLookup = (roster: () => Roster, ended: (ref: string) => boolean, changes: Pick<Pulse, "sequence" | "after">, report: Report): TendyLookup => ({
  find: (ref) => findTendy(roster(), ref),
  get: (id) => getTendy(roster(), id),
  ended,
  ambiguous: (ref) => ambiguousTendy(roster(), ref),
  now: roster,
  watch: (seen, signal) => {
    const following = async (): Promise<void> => {
      let at: number | null = changes.sequence()
      seen(roster())
      while (at !== null) {
        at = await changes.after(at, signal)
        if (at !== null) seen(roster())
      }
    }
    void following().catch((error: unknown) => report("a roster watcher stopped", error))
  },
})
