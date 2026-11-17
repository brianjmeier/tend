import type { At, MachineEntry } from "../../../../packages/protocol/src/index"
import type { MachineId } from "../../../../packages/world/src/index"
import type { Link, LinkState } from "../link/index"

export type Heard = {
  seen(): At | null
  entry(): MachineEntry
}

const isConnected = (state: LinkState): boolean => state.kind === "connected"

export const heardOver = (machine: MachineId, link: Link, touched: () => void, signal: AbortSignal): Heard => {
  let was = link.state()
  let seen: At | null = isConnected(was) ? was.since : null
  link.watch((next) => {
    const flipped = isConnected(next) !== isConnected(was)
    was = next
    if (!flipped) return
    seen = next.since
    touched()
  }, signal)
  return {
    seen: () => seen,
    entry: () => (isConnected(link.state()) ? { kind: "connected", machine } : { kind: "notConnected", machine, lastConnected: seen }),
  }
}

export const unheard = (machine: MachineId): MachineEntry => ({ kind: "notConnected", machine, lastConnected: null })
