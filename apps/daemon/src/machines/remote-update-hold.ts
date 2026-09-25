/** A remote daemon's update fence, reached through its machine-specific SSH
 * socket forward. The response body stays open until the old daemon stops. */

export type RemoteUpdateHold = {
  /** Refuse to stop a predecessor if its fence has already gone away. */
  alive(): boolean
  /** Mark a successful handoff before the service stop closes the socket. */
  commit(): Promise<void>
  /** Release the socket even when staging, commit, or activation fails. */
  close(): Promise<void>
}

/** The force hold deliberately has no commit operation: if service stop
 * fails, closing its socket releases the still-running predecessor. */
export type RemoteForcedUpdateHold = Pick<RemoteUpdateHold, "alive" | "close">

const unavailable = () => new Error("The remote Tend daemon could not hold active conversations for an update; its service was left running.")
const leaseLine = /^ready ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\n$/
const unixFetch = fetch as typeof fetch & ((url: string, init: RequestInit & { readonly unix: string }) => Promise<Response>)
const defaultReadyDeadline = (expire: () => void): (() => void) => {
  const timer = setTimeout(expire, 35_000)
  return () => clearTimeout(timer)
}

const openHold = async (
  socketPath: string,
  signal: AbortSignal,
  readyDeadline: (expire: () => void) => () => void,
  route: "/v1/update/hold" | "/v1/update/force-hold",
): Promise<RemoteUpdateHold> => {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener("abort", abort, { once: true })
  if (signal.aborted) abort()
  const clearReadyDeadline = readyDeadline(abort)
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
        const answer = await unixFetch("http://tend.local/v1/rpc/updates.commit", {
          unix: socketPath,
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lease }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]),
        }).catch(() => { throw unavailable() })
        await answer.body?.cancel().catch(() => undefined)
        if (answer.status !== 200 || lost || controller.signal.aborted) throw unavailable()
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
  readyDeadline: (expire: () => void) => () => void = defaultReadyDeadline,
): Promise<RemoteUpdateHold> => openHold(socketPath, signal, readyDeadline, "/v1/update/hold")

export const openRemoteForcedUpdateHold = async (
  socketPath: string,
  signal: AbortSignal,
  readyDeadline: (expire: () => void) => () => void = defaultReadyDeadline,
): Promise<RemoteForcedUpdateHold> => {
  const hold = await openHold(socketPath, signal, readyDeadline, "/v1/update/force-hold")
  return { alive: hold.alive, close: hold.close }
}
