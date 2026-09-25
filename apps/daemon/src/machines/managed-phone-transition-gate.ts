/** One daemon-owned admission turn per managed machine. Activation and
 * presence-first recovery share this gate, so recovery cannot prove all
 * transient units quiescent while activation is about to launch another. */

import type { DaemonScope } from "../runtime/daemon-runtime"
import { createSerialWorker, type SerialWorker } from "../runtime/serial-worker"
import { isRemoteMachineId } from "./machine-id"

export type ManagedPhoneTransitionGate = Readonly<{
  run<T>(machineId: string, work: () => Promise<T>): Promise<T>
}>

export const createManagedPhoneTransitionGate = (input: {
  readonly scope: DaemonScope
}): ManagedPhoneTransitionGate => {
  const owner = input.scope.child()
  const workers = new Map<string, SerialWorker>()
  return {
    run: <T>(machineId: string, work: () => Promise<T>): Promise<T> => {
      if (!isRemoteMachineId(machineId)) return Promise.reject(new Error("The managed machine phone transition was refused."))
      if (!owner.accepting) return Promise.reject(new Error("The managed machine phone transition has stopped."))
      let worker = workers.get(machineId)
      if (worker === undefined) {
        worker = createSerialWorker({ parent: owner, closedMessage: "The managed machine phone transition has stopped." })
        workers.set(machineId, worker)
      }
      return worker.serialize(work)
    },
  }
}
