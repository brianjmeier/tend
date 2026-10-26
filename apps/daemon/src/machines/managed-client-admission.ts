/** Revocable admission around every client handle handed out for one managed
 * machine. A fence closes the door synchronously, then joins issued work;
 * already-held handles never regain admission after a later release. */

import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { isRemoteMachineId } from "./machine-id"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const refused = (): Error => new Error("The managed machine client is fenced.")
const uncertain = (): Error => new Error("The managed machine client has an uncertain write after fencing.")

const TOKEN = Symbol("managed client admission generation")
export type ManagedClientFence = Readonly<{ readonly generation: number; readonly [TOKEN]: true }>

const ABORTABLE_READS: ReadonlySet<string> = new Set([
  "board.read", "board.comments.list", "boards.archived", "boards.capture.listen",
  "sessions.messages", "sessions.transcript", "sessions.peers", "sessions.mailAmong", "sessions.agentInfo", "sessions.programs", "sessions.archived", "sessions.openAsks",
  "requests.list", "stations.programs", "stations.models", "stations.source", "stations.history",
  "credentials.list", "accounts.list", "accounts.signIn.status", "agents.policy", "memory.machines", "tools",
])
const isSessionStateWait = (name: string, input: unknown): boolean =>
  name === "sessions.await" && isRecord(input) && input.session !== undefined
const rpcKindOf = (name: string, input: unknown): "read" | "write" =>
  ABORTABLE_READS.has(name) || isSessionStateWait(name, input) ? "read" : "write"

type Pending = { readonly abort: AbortController; readonly kind: "read" | "write"; readonly settled: Promise<void> }

export const createManagedClientAdmission = (input: {
  readonly scope: DaemonScope
  readonly machineId: string
}) => {
  if (!isRemoteMachineId(input.machineId)) throw refused()
  let fenced = false
  let generation = 0
  let token: ManagedClientFence | undefined
  let fencing: Promise<ManagedClientFence> | undefined
  let drained = false
  const handles = new Set<{ active: boolean }>()
  const pending = new Set<Pending>()
  const streams = new Set<DaemonScope>()
  const assertOpen = (handle?: { active: boolean }): void => {
    if (fenced || handle?.active === false || !input.scope.accepting) throw refused()
  }
  const tracked = <T>(handle: { active: boolean }, kind: "read" | "write",
    call: (signal: AbortSignal) => Promise<T>, callerSignal?: AbortSignal): Promise<T> => {
    assertOpen(handle)
    const abort = new AbortController()
    const signal = callerSignal === undefined ? abort.signal : AbortSignal.any([abort.signal, callerSignal])
    const running = call(signal)
    let entry!: Pending
    const returned = Promise.resolve(running).then(
      value => {
        pending.delete(entry)
        if (!handle.active) throw kind === "write" ? uncertain() : refused()
        return value
      },
      error => { pending.delete(entry); throw error },
    )
    entry = { abort, kind, settled: returned.then(() => undefined, () => undefined) }
    pending.add(entry)
    return returned
  }
  const issue = (raw: DaemonChannelClient): DaemonChannelClient => {
    assertOpen()
    const handle = { active: true }
    handles.add(handle)
    return {
      rpc: (name, value, options) => tracked(handle, rpcKindOf(name, value), signal => raw.rpc(name, value, { ...options, signal }), options?.signal),
      view: (stationId, fingerprint, options) => tracked(handle, "read", signal => raw.view(stationId, fingerprint, { ...options, signal }), options?.signal),
      readSnapshots: (handlers) => tracked(handle, "read", signal => raw.readSnapshots({ ...handlers, signal,
        onOpen: identity => { if (handle.active) handlers.onOpen(identity) },
        onSnapshot: snapshot => handle.active ? handlers.onSnapshot(snapshot) : undefined,
        onClosed: () => { if (handle.active) handlers.onClosed() },
      }), handlers.signal),
      openConversationStream: (sessionId, parent) => {
        assertOpen(handle)
        const owner = parent.child()
        streams.add(owner)
        owner.own(() => { streams.delete(owner) })
        try {
          return tracked(handle, "read", () => raw.openConversationStream(sessionId, owner)).catch(async error => {
            await owner.close()
            throw error
          })
        } catch (error) {
          void owner.close().catch(() => undefined)
          throw error
        }
      },
      ...(raw.registerPublicationOwner === undefined ? {} : { registerPublicationOwner: (value, options) => tracked(handle, "write",
        signal => raw.registerPublicationOwner!(value, { ...options, signal }), options?.signal) }),
      ...(raw.readMachineSealBinding === undefined ? {} : { readMachineSealBinding: (value, options) => tracked(handle, "read",
        signal => raw.readMachineSealBinding!(value, { ...options, signal }), options?.signal) }),
      ...(raw.replaceMachineGrants === undefined ? {} : { replaceMachineGrants: (projection, homeToken, options) => tracked(handle, "write",
        signal => raw.replaceMachineGrants!(projection, homeToken, { ...options, signal }), options?.signal) }),
      ...(raw.readMachineGrantStatus === undefined ? {} : { readMachineGrantStatus: (homeToken, options) => tracked(handle, "read",
        signal => raw.readMachineGrantStatus!(homeToken, { ...options, signal }), options?.signal) }),
    }
  }
  const runForward = <T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const handle = { active: true }
    handles.add(handle)
    const running = tracked(handle, "write", work)
    void running.then(() => handles.delete(handle), () => handles.delete(handle))
    return running
  }
  const fence = (): Promise<ManagedClientFence> => {
    if (fencing !== undefined) return fencing
    fenced = true
    generation += 1
    token = Object.freeze({ generation, [TOKEN]: true as const })
    for (const handle of handles) handle.active = false
    handles.clear()
    const issued = [...pending]
    const ownedStreams = [...streams]
    for (const entry of issued) entry.abort.abort(refused())
    fencing = (async () => {
      const closed = await Promise.allSettled(ownedStreams.map(scope => scope.close()))
      await Promise.all(issued.map(entry => entry.settled))
      const errors = closed.filter((result): result is PromiseRejectedResult => result.status === "rejected").map(result => result.reason)
      if (errors.length > 0) throw new AggregateError(errors, "The managed machine client stream could not be retired.")
      if (issued.some(entry => entry.kind === "write")) throw uncertain()
      drained = true
      return token!
    })()
    return fencing
  }
  const release = (held: ManagedClientFence): void => {
    if (!fenced || !drained || held !== token || held.generation !== generation ||
        pending.size > 0 || streams.size > 0) throw new Error("The managed machine client generation cannot be released.")
    fenced = false
    drained = false
    token = undefined
    fencing = undefined
  }
  /** An optional cutover must not manufacture an uncertain write merely by
   * retiring a busy healthy client. Checking and closing are one synchronous
   * turn; an already-standing fence keeps its exact outcome. */
  const tryFenceWhenIdle = (): Promise<ManagedClientFence | undefined> => {
    if (fencing !== undefined) return fencing
    assertOpen()
    if ([...pending].some(entry => entry.kind === "write")) return Promise.resolve(undefined)
    return fence()
  }
  return { issue, runForward, fence, tryFenceWhenIdle, release,
    holds: (held: ManagedClientFence) => fenced && held === token,
    isOpen: () => !fenced && input.scope.accepting,
  }
}
