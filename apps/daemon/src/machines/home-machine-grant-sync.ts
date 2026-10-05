/** A home-side full-snapshot grant convergence attempt. Connect/reconnect and
 * committed home grant changes share this owner. An offline machine or a lost
 * answer stays pending until an exact revision+digest is durably acknowledged. */

import { machineGrantDigest, type MachineGrantProjection, type MachineGrantReceipt } from "./machine-device-grants"

export type MachineGrantSyncOutcome = Readonly<
  { state: "converged"; revision: number } | { state: "pending"; revision: number }
>

export const createHomeMachineGrantSync = (options: {
  readonly projection: () => Promise<MachineGrantProjection>
  readonly send: (projection: MachineGrantProjection) => Promise<MachineGrantReceipt>
  readonly status: () => Promise<MachineGrantReceipt>
  /** Home's durable acknowledgment ledger. A lost write leaves pending. */
  readonly onConverged?: (projection: MachineGrantProjection, receipt: MachineGrantReceipt) => Promise<void>
}) => {
  let inFlight: Promise<MachineGrantSyncOutcome> | undefined
  let requested = 0
  const synchronize = (): Promise<MachineGrantSyncOutcome> => {
    requested += 1
    if (inFlight !== undefined) return inFlight
    // Defer entry until this exact promise has been published. Clearing it in
    // the same synchronous turn as the final check leaves no settled-promise
    // window in which a newer request could disappear behind old convergence.
    const started = Promise.resolve().then(async (): Promise<MachineGrantSyncOutcome> => {
      try {
        let lastRevision = 0
        for (let round = 0; round < 8; round += 1) {
          const roundRequest = requested
          const wanted = await options.projection()
          lastRevision = wanted.revision
          let observed: MachineGrantReceipt
          try { observed = await options.send(wanted) }
          catch {
            try { observed = await options.status() }
            catch {
              if (requested !== roundRequest) continue
              return { state: "pending", revision: wanted.revision }
            }
          }
          if (observed.version !== 1 || observed.revision !== wanted.revision || observed.digest !== machineGrantDigest(wanted)) {
            if (requested !== roundRequest) continue
            return { state: "pending", revision: wanted.revision }
          }
          const latest = await options.projection()
          if (latest.revision !== wanted.revision || machineGrantDigest(latest) !== observed.digest) continue
          try { await options.onConverged?.(wanted, observed) }
          catch { return { state: "pending", revision: wanted.revision } }
          // Pair/revoke can commit while the home saves this ACK. A request
          // during the final read also invalidates its possibly older snapshot.
          const finalRequest = requested
          const final = await options.projection()
          lastRevision = final.revision
          if (finalRequest === requested && final.revision === wanted.revision && machineGrantDigest(final) === observed.digest) {
            return { state: "converged", revision: final.revision }
          }
        }
        return { state: "pending", revision: lastRevision }
      } finally {
        if (inFlight === started) inFlight = undefined
      }
    })
    inFlight = started
    return started
  }
  return { synchronize, onReconnect: synchronize }
}
