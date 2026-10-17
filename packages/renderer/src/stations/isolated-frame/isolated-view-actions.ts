import { isStationId } from "../../../../protocol/src/wire-vocabulary"
import { MAX_ACTIONS_PER_FRAME, MAX_PENDING_ACTIONS } from "../isolated-view-bridge"
import type { Timers } from "../../../../protocol/src/timers"
import { UNREACHABLE_AFTER_MS } from "../../../../protocol/src/connection-state"

export type IsolatedViewActions = {
  readonly dispatch: (name: string, input: object) => Promise<object>
  readonly dispatchStation: (stationId: string, action: string, input: object) => Promise<object>
  readonly receive: (message: unknown) => boolean
}

export const ISOLATED_ACTION_TIMEOUT_MS = UNREACHABLE_AFTER_MS + 30_000

type Held = {
  resolve(value: object): void
  reject(reason: Error): void
}

export const createIsolatedViewActions = (options: {
  post: (message: unknown) => boolean
  timers: Timers
  timeoutMs: number
}): IsolatedViewActions => {
  const timeoutMs = options.timeoutMs
  const waiting = new Map<number, Held>()
  let nextActionId = 1

  const press = (name: string, stationId: string | null, input: object): Promise<object> =>
    new Promise<object>((resolve, reject) => {
      if (waiting.size >= MAX_PENDING_ACTIONS || nextActionId > MAX_ACTIONS_PER_FRAME) {
        reject(new Error("The isolated view action channel is unavailable."))
        return
      }
      const id = nextActionId
      nextActionId += 1
      const timeout = options.timers.setTimeout(() => {
        waiting.delete(id)
        options.post({ kind: "action-abandoned", id })
        reject(new Error("The isolated view action did not answer in time."))
      }, timeoutMs)
      waiting.set(id, {
        resolve: value => { options.timers.clearTimeout(timeout); resolve(value) },
        reject: error => { options.timers.clearTimeout(timeout); reject(error) },
      })
      const message = stationId === null
        ? { kind: "action", id, name, input }
        : { kind: "action", id, name, stationId, input }
      if (!options.post(message)) {
        options.timers.clearTimeout(timeout)
        waiting.delete(id)
        nextActionId = id
        reject(new Error("The isolated view action channel is unavailable."))
      }
    })

  return {
    dispatch: (name, input) => press(name, null, input),
    dispatchStation: (stationId, action, input) =>
      isStationId(stationId)
        ? press(action, stationId, input)
        : Promise.reject(new Error("The name an isolated view pressed is not a station id.")),
    receive: message => {
      if (typeof message !== "object" || message === null) return false
      const kind = Reflect.get(message, "kind")
      if (kind !== "action-result" && kind !== "action-error") return false
      const id = Reflect.get(message, "id")
      if (!Number.isSafeInteger(id)) return false
      const held = waiting.get(id)
      if (held === undefined) return false
      waiting.delete(id)
      if (kind === "action-error") {
        const text = Reflect.get(message, "message")
        held.reject(new Error(typeof text === "string" ? text.slice(0, 1000) : "Action failed."))
      } else {
        held.resolve(Reflect.get(message, "result"))
      }
      return true
    },
  }
}
