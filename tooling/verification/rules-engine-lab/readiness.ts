import type { Timers } from "../../../packages/protocol/src/timers"

export const waitForOwnedReadiness = (ports: {
  timers: Timers
  signal: AbortSignal
  timeoutMs: number
  watch(notify: () => void): { close(): void }
  check(signal: AbortSignal): Promise<boolean>
  timeout(): Error
  cancelled(): Error
}): Promise<void> => new Promise((resolve, reject) => {
  const controller = new AbortController()
  let closed = false, next: unknown, watcher: { close(): void } | null = null
  let flight: Promise<boolean> | null = null
  const deadline = ports.timers.setTimeout(() => finish(ports.timeout()), ports.timeoutMs)
  const onAbort = () => finish(ports.cancelled())
  function finish(error?: Error) {
    if (closed) return
    closed = true
    ports.timers.clearTimeout(deadline)
    if (next !== undefined) ports.timers.clearTimeout(next)
    watcher?.close()
    ports.signal.removeEventListener("abort", onAbort)
    if (error !== undefined) controller.abort(error)
    const joined = flight
    if (joined === null) { if (error) reject(error); else resolve(); return }
    void joined.then(() => { if (error) reject(error); else resolve() }, () => { if (error) reject(error); else resolve() })
  }
  function probe() {
    if (closed || flight !== null) return
    if (next !== undefined) ports.timers.clearTimeout(next)
    let check: Promise<boolean>
    try { check = ports.check(controller.signal) }
    catch (error) { finish(error instanceof Error ? error : new Error(String(error))); return }
    flight = check
    void check.then((ready) => {
      flight = null
      if (closed) return
      if (ready) finish()
      else next = ports.timers.setTimeout(probe, 100)
    }, (error) => {
      flight = null
      if (!closed) finish(error instanceof Error ? error : new Error(String(error)))
    })
  }
  ports.signal.addEventListener("abort", onAbort, { once: true })
  if (ports.signal.aborted) { onAbort(); return }
  try {
    watcher = ports.watch(probe)
    if (closed) watcher.close()
    else probe()
  } catch (error) { finish(error instanceof Error ? error : new Error(String(error))) }
})
