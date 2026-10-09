import { realTimers } from "../../../packages/protocol/src/timers"
import { createStreamObjectConsumer, STREAM_BOARD_MAX_BYTES } from "../../../packages/protocol/src/stream-objects"

export const rpc = async (socket: string, name: string, input: unknown, credential?: string): Promise<unknown> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST", headers: { "content-type": "application/json", ...(credential === undefined ? {} : { authorization: `Bearer ${credential}` }) }, body: JSON.stringify(input) })
  const body = await response.text()
  if (!response.ok) throw new Error(`${name} refused (${response.status}): ${body}`)
  return JSON.parse(body)
}
export const waitForSnapshot = async (socket: string, accepts: (snapshot: any) => boolean, timeoutMs: number, signal?: AbortSignal): Promise<any> => {
  const response = await fetch("http://tend.local/v1/board/stream", { unix: socket, ...(signal === undefined ? {} : { signal }) })
  if (!response.ok || response.body === null) throw new Error(`Board stream refused (${response.status}).`)
  const reader = response.body.getReader()
  let found: any, last: any, failure: Error | undefined
  const consumer = createStreamObjectConsumer({ timers: realTimers, maxObjectBytes: STREAM_BOARD_MAX_BYTES,
    onObject(value) {
      if (typeof value !== "object" || value === null || !("type" in value) || value.type !== "snapshot" || !("snapshot" in value)) return
      last = value.snapshot
      if (accepts(value.snapshot)) found = value.snapshot
    },
    onFailure(error) { failure = error },
  })
  const deadline = realTimers.setTimeout(() => void reader.cancel("Board stream readiness timed out").catch(() => {}), timeoutMs)
  const onAbort = () => { void reader.cancel(signal?.reason).catch(() => {}) }
  signal?.addEventListener("abort", onAbort, { once: true })
  if (signal?.aborted) onAbort()
  try {
    while (found === undefined && failure === undefined) {
      const frame = await reader.read()
      if (frame.done) break
      await consumer.receive(frame.value)
    }
    if (signal?.aborted) throw signal.reason ?? new Error("Board stream was cancelled.")
    if (failure !== undefined) throw failure
    if (found === undefined) throw new Error(`Board stream ended before the requested snapshot (${timeoutMs}ms); last station frames: ${JSON.stringify(last?.stations?.map((station: any) => ({ id: station.id, frame: station.frame })))}`)
    return found
  } finally { realTimers.clearTimeout(deadline); signal?.removeEventListener("abort", onAbort); consumer.cancel(); await reader.cancel().catch(() => {}); reader.releaseLock() }
}
export const snapshot = (socket: string): Promise<any> => waitForSnapshot(socket, () => true, 10_000)
