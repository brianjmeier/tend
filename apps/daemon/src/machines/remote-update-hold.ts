import { armDeadline } from "../runtime/deadline"
import type { Timers } from "../runtime/timers"

export type RemoteUpdateHold = {
  alive(): boolean
  commit(): Promise<void>
  close(): Promise<void>
}

export type RemoteForcedUpdateHold = Pick<RemoteUpdateHold, "alive" | "close">

const unavailable = () => new Error("The remote Tend daemon could not hold active conversations for an update; its service was left running.")
const leaseLine = /^ready ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\n$/
const COMMIT_DEADLINE_MS = 5_000

export type HoldFetch = (url: string, init: RequestInit & { readonly unix: string; readonly timeout: false }) => Promise<Response>

export const runtimeHoldFetch: HoldFetch = (url, init) => fetch(url, init)

const openHold = async (
  socketPath: string,
  signal: AbortSignal,
  timers: Timers,
  route: "/v1/update/hold" | "/v1/update/force-hold",
  unixFetch: HoldFetch,
): Promise<RemoteUpdateHold> => {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener("abort", abort, { once: true })
  if (signal.aborted) abort()
  const handle = timers.setTimeout(abort, 35_000)
  const clearReadyDeadline = () => timers.clearTimeout(handle)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let closed = false
  let lost = false
  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    clearReadyDeadline()
    signal.removeEventListener("abort", abort)
    controller.abort()
    await reader?.cancel().catch(() => undefined)
    reader?.releaseLock()
  }
  try {
    const response = await unixFetch(`http://tend.local${route}`, {
      unix: socketPath,
      signal: controller.signal,
      timeout: false,
    })
    if (response.status !== 200 || response.headers.get("content-type") !== "application/x-tend-update-hold") {
      await response.body?.cancel().catch(() => undefined)
      throw unavailable()
    }
    reader = response.body?.getReader()
    if (reader === undefined) throw unavailable()
    const bytes: number[] = []
    while (bytes.length < 43) {
      const next = await reader.read()
      if (next.done || next.value === undefined || bytes.length + next.value.length > 43) throw unavailable()
      bytes.push(...next.value)
    }
    const match = leaseLine.exec(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)))
    if (match === null) throw unavailable()
    clearReadyDeadline()
    const lease = match[1]!
    void reader.read().then(
      () => { lost = true },
      () => { lost = true },
    )
    return {
      alive: () => !closed && !lost && !controller.signal.aborted,
      commit: async () => {
        if (closed || lost || controller.signal.aborted) throw unavailable()
        const deadline = new AbortController()
        const expiry = armDeadline({ ms: COMMIT_DEADLINE_MS, timers }, () => deadline.abort())
        try {
          const answer = await unixFetch("http://tend.local/v1/rpc/updates.commit", {
            unix: socketPath,
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ lease }),
            signal: AbortSignal.any([controller.signal, deadline.signal]),
            timeout: false,
          }).catch(() => { throw unavailable() })
          await answer.body?.cancel().catch(() => undefined)
          if (answer.status !== 200 || lost || controller.signal.aborted) throw unavailable()
        } finally {
          expiry.release()
        }
      },
      close,
    }
  } catch (error) {
    await close()
    throw error
  }
}

export const openRemoteUpdateHold = (
  socketPath: string,
  signal: AbortSignal,
  timers: Timers,
  unixFetch: HoldFetch,
): Promise<RemoteUpdateHold> => openHold(socketPath, signal, timers, "/v1/update/hold", unixFetch)

export const openRemoteForcedUpdateHold = async (
  socketPath: string,
  signal: AbortSignal,
  timers: Timers,
  unixFetch: HoldFetch,
): Promise<RemoteForcedUpdateHold> => {
  const hold = await openHold(socketPath, signal, timers, "/v1/update/force-hold", unixFetch)
  return { alive: hold.alive, close: hold.close }
}
