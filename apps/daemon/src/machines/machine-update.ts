import type { ConnectionState } from "../../../../packages/protocol/src/connection-state"
import type { Convergence } from "./machine-provisioner"

type Phase = "deploying" | "landed" | "answered"

export type MachineUpdateTracker = {
  begin(convergence: Convergence): ConnectionState
  landed(): ConnectionState | null
  answered(): ConnectionState | null
  settled(stationId: string): ConnectionState | null
  drop(): void
  to(): string | null
}

export const createMachineUpdate = (ownedStations: () => readonly string[]): MachineUpdateTracker => {
  const settled = new Set<string>()
  let standing: { readonly convergence: Convergence; phase: Phase } | undefined

  const progress = (): ConnectionState | null => {
    if (standing === undefined) return null
    const { convergence: { from, to }, phase } = standing
    const owned = ownedStations()
    const loaded = owned.filter((stationId) => settled.has(stationId)).length
    if (phase !== "deploying" && loaded < owned.length) return { kind: "updating", from, to, loading: { activated: loaded, of: owned.length } }
    if (phase !== "answered") return { kind: "updating", from, to, loading: null }
    standing = undefined
    return { kind: "connected" }
  }

  const advance = (from: Phase, to: Phase): ConnectionState | null => {
    if (standing?.phase !== from) return null
    standing.phase = to
    return progress()
  }

  return {
    begin: (convergence) => {
      standing = { convergence, phase: "deploying" }
      return progress()!
    },
    landed: () => advance("deploying", "landed"),
    answered: () => advance("landed", "answered"),
    settled: (stationId) => {
      settled.add(stationId)
      return progress()
    },
    drop: () => { standing = undefined },
    to: () => standing?.convergence.to ?? null,
  }
}
