import { HOME_MACHINE, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { farEnds } from "../../../../packages/pipe/src/far"
import type { MachineId, World } from "../../../../packages/world/src/index"
import { farLink, type LinkCredential, type Served, type ToHome } from "../link/index"
import type { Report } from "../scope/task"
import type { Pulse } from "../serve/pulse"

export type Procedure = (by: Hand, input: Json, signal: AbortSignal) => ReturnType<Served["call"]>

export const farServed = (procedures: Readonly<Record<string, Procedure>>, frames: Served["frames"]): Served => ({
  call: (by, procedure, input, signal) => {
    const answer = Object.hasOwn(procedures, procedure) ? procedures[procedure] : undefined
    if (answer === undefined) return Promise.resolve({ kind: "failed", why: `this machine serves no ${procedure} over its link: it serves ${Object.keys(procedures).join(", ")}` })
    return answer(by, input, signal)
  },
  frames,
})

export const ticksOf = (pulse: Pick<Pulse, "after">): Served["frames"] =>
  async function* (from, signal) {
    let seen = from
    let at = await pulse.after(seen, signal)
    while (at !== null) {
      yield { revision: at, body: null }
      seen = at
      at = await pulse.after(seen, signal)
    }
  }

export type FarSide = { readonly machine: MachineId; readonly credential: LinkCredential | null; readonly socket: string; readonly served: Served }

export type Serving = { readonly kind: "serving"; readonly home: ToHome } | { readonly kind: "not-serving"; readonly why: string } | { readonly kind: "refused"; readonly why: string }

export const serveFar = async (side: FarSide, world: Pick<World, "sockets" | "clock" | "ids">, report: Report, life: AbortSignal): Promise<Serving> => {
  if (side.machine === HOME_MACHINE) return { kind: "not-serving", why: "Home serves no far ends: other machines are reached from Home, never the other way" }
  if (side.credential === null) return { kind: "not-serving", why: `${side.machine} was handed no link credential when it started, so it serves no far ends` }
  const ends = await farEnds(world, side.socket)
  if (ends.kind !== "serving") return ends
  life.addEventListener("abort", () => { void ends.close().catch((error: unknown) => report(`the far ends on ${side.socket} would not close`, error)) }, { once: true })
  const linked = farLink(ends.ends, HOME_MACHINE as MachineId, side.credential, side.served, world, report, life)
  void linked.served.catch((error: unknown) => report(`serving the link from Home on ${side.socket} failed`, error))
  return { kind: "serving", home: linked }
}
