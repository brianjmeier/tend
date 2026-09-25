/** A home-side full-snapshot grant convergence attempt. This owner is called
 * after a managed machine connects or reconnects; pair/revoke policy does not
 * call it yet. An offline machine or a lost answer remains a technical pending
 * fact until an exact revision+digest is observed. */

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
  const synchronize = (): Promise<MachineGrantSyncOutcome> => {
    if (inFlight !== undefined) return inFlight
    const run = async (): Promise<MachineGrantSyncOutcome> => {
      let lastRevision = 0
      for (let round = 0; round < 8; round += 1) {
        const wanted = await options.projection()
        lastRevision = wanted.revision
        let observed: MachineGrantReceipt
        try { observed = await options.send(wanted) }
        catch {
          try { observed = await options.status() }
          catch { return { state: "pending", revision: wanted.revision } }
        }
        if (observed.version !== 1 || observed.revision !== wanted.revision || observed.digest !== machineGrantDigest(wanted)) {
          return { state: "pending", revision: wanted.revision }
        }
        const latest = await options.projection()
        if (latest.revision === wanted.revision && machineGrantDigest(latest) === observed.digest) {
          try { await options.onConverged?.(wanted, observed) }
          catch { return { state: "pending", revision: wanted.revision } }
          return { state: "converged", revision: latest.revision }
        }
      }
      return { state: "pending", revision: lastRevision }
    }
    const started = run()
    inFlight = started
    void started.finally(() => { if (inFlight === started) inFlight = undefined }).catch(() => undefined)
    return started
  }
  return { synchronize, onReconnect: synchronize }
}
