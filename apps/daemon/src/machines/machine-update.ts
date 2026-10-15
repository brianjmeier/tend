import type { ConnectionState } from "../../../../packages/protocol/src/connection-state"
import type { MachineSettling } from "../../../../packages/protocol/src/snapshot-merge"
import type { Convergence } from "./machine-provisioner"

export type MachineUpdateTracker = {
  begin(convergence: Convergence): ConnectionState
  landed(): ConnectionState | null
  answered(): MachineSettling | null
  drop(): void
  to(): string | null
}

export const createMachineUpdate = (): MachineUpdateTracker => {
  let standing: { readonly convergence: Convergence; phase: "deploying" | "landed" } | undefined

  const updating = ({ from, to }: Convergence): ConnectionState => ({ kind: "updating", from, to, loading: null })

  return {
    begin: (convergence) => {
      standing = { convergence, phase: "deploying" }
      return updating(convergence)
    },
    landed: () => {
      if (standing?.phase !== "deploying") return null
      standing.phase = "landed"
      return updating(standing.convergence)
    },
    answered: () => {
      if (standing?.phase !== "landed") return null
      const { from, to } = standing.convergence
      standing = undefined
      return { kind: "settling", from, to }
    },
    drop: () => { standing = undefined },
    to: () => standing?.convergence.to ?? null,
  }
}
