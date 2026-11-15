import type { TendyId } from "../../../../packages/protocol/src/index"
import type { TendyTurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import { expandToJsonSchema } from "../../../../packages/tend/src/action-schema"
import { refusal } from "../../../../packages/tend/src/answers"
import { ambiguousTendy, findTendy, getTendy, type RoleBook, type Roster, type TendyLookup } from "../../../../packages/tend/src/ports"
import type { Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { Pulse } from "../serve/pulse"

export const roleBookOf = (registry: Registry): RoleBook => ({
  role: (id) => registry.role(id),
  roles: () => registry.roles().map((info) => info.id),
  input: (call) => {
    const action = registry.action(call)
    return action === null ? null : expandToJsonSchema(action.input)
  },
})

export const rosterLookup = (roster: () => Roster, changes: Pick<Pulse, "sequence" | "after">, report: Report): TendyLookup => ({
  find: (ref) => findTendy(roster(), ref),
  get: (id) => getTendy(roster(), id),
  ended: () => false,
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

export type Spoken = {
  said(tendy: TendyId): void
  readonly events: TurnEvents
}

const notWired = async (what: string) => refusal("unreachable", `${what} is not wired in the daemon yet`)

export const spokenTurns = (): Spoken => {
  const listeners = new Set<(heard: TendyTurnEvent) => void>()
  return {
    said: (tendy) => listeners.forEach((listener) => listener({ tendy, event: { kind: "person-said" } })),
    events: {
      subscribe: (signal) => {
        const queue: TendyTurnEvent[] = []
        const wakes: (() => void)[] = []
        const wake = (): void => wakes.splice(0).forEach((woken) => woken())
        const listener = (heard: TendyTurnEvent): void => {
          queue.push(heard)
          wake()
        }
        if (!signal.aborted) listeners.add(listener)
        signal.addEventListener(
          "abort",
          () => {
            listeners.delete(listener)
            wake()
          },
          { once: true },
        )
        return (async function* () {
          while (!signal.aborted) {
            const heard = queue.shift()
            if (heard === undefined) await new Promise<void>((resolve) => wakes.push(resolve))
            else yield heard
          }
        })()
      },
      switch: () => notWired("switching a Tendy's program"),
      stop: () => notWired("stopping a Tendy's turn"),
    },
  }
}
