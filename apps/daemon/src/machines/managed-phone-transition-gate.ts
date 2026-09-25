/** One daemon-owned admission turn per managed machine. Activation and
 * presence-first recovery share this gate, so recovery cannot prove all
 * transient units quiescent while activation is about to launch another. */

import type { DaemonScope } from "../runtime/daemon-runtime"
import { createSerialWorker, type SerialWorker } from "../runtime/serial-worker"
import { isRemoteMachineId } from "./machine-id"

const TURN = Symbol("managed phone transition turn")
export type ManagedPhoneTransitionTurn = Readonly<{ readonly machineId: string; readonly [TURN]: true }>

export type ManagedPhoneTransitionGate = Readonly<{
  run<T>(machineId: string, work: (turn: ManagedPhoneTransitionTurn) => Promise<T>): Promise<T>
  /** Only a token created by this gate inside the current machine's running
   * turn may enter the ungated recovery core. */
  assertHeld(turn: ManagedPhoneTransitionTurn, machineId: string): void
}>

export const createManagedPhoneTransitionGate = (input: {
  readonly scope: DaemonScope
}): ManagedPhoneTransitionGate => {
  const owner = input.scope.child()
  const workers = new Map<string, SerialWorker>()
  const held = new WeakMap<ManagedPhoneTransitionTurn, string>()
  return {
    run: <T>(machineId: string, work: (turn: ManagedPhoneTransitionTurn) => Promise<T>): Promise<T> => {
      if (!isRemoteMachineId(machineId)) return Promise.reject(new Error("The managed machine phone transition was refused."))
      if (!owner.accepting) return Promise.reject(new Error("The managed machine phone transition has stopped."))
      let worker = workers.get(machineId)
      if (worker === undefined) {
        worker = createSerialWorker({ parent: owner, closedMessage: "The managed machine phone transition has stopped." })
        workers.set(machineId, worker)
      }
      return worker.serialize(async () => {
        const turn: ManagedPhoneTransitionTurn = Object.freeze({ machineId, [TURN]: true as const })
        held.set(turn, machineId)
        try { return await work(turn) }
        finally { held.delete(turn) }
      })
    },
    assertHeld: (turn, machineId) => {
      if (held.get(turn) !== machineId) throw new Error("The managed machine phone transition turn was refused.")
    },
  }
}
