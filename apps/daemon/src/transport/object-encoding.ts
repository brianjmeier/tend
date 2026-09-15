import { Effect } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { encodeStreamObject, encodeStreamObjectFailure, platformGzip, STREAM_BLOCK_BYTES, STREAM_BOARD_MAX_BYTES, StreamObjectError, type EncodeStreamObjectOptions, type StreamCodec } from "../../../../packages/protocol/src/stream-objects"
import { report, reporterOf, type Report } from "../runtime/report"

/** One daemon-owned codec pool, shared by streams. No cache retains previous revisions. */
export const createObjectEncodingRuntime = (options: { scope: DaemonScope; gzip?: StreamCodec; report?: Report }) => {
  type Job = { bytes: Uint8Array; options: Parameters<StreamCodec>[1]; abort: AbortController; resolve(value: Uint8Array): void; reject(error: unknown): void; detach(): void }
  const waiting: Job[] = [], running = new Set<Job>()
  const speak = reporterOf(options.report)
  let closed = false, overloadSpoken = false
  const drainWakers: (() => void)[] = []
  const cancelled = () => new DOMException("Object encoding was cancelled.", "AbortError")
  const full = () => running.size >= 2 && waiting.length >= 32
  /* One line per overload episode — the counts at the moment the pool filled —
     rather than one per caller the episode turned away. */
  const speakOverload = (outcome: "refused" | "waiting") => {
    if (overloadSpoken) return
    overloadSpoken = true
    speak(`[tend] object compression is full (${running.size} running, ${waiting.length} queued); a caller is ${outcome}.`, undefined)
  }
  const scope = options.scope.child(() => {
    closed = true
    for (const job of waiting.splice(0)) { job.detach(); job.reject(cancelled()) }
    for (const job of running) job.abort.abort()
  })
  const start = (job: Job) => {
    running.add(job)
    scope.runFork(Effect.promise(async () => {
      try {
        // Promise-only codecs may complete entirely in microtasks. A real
        // event-loop turn between blocks lets control sockets and timers run.
        await new Promise<void>(resolve => setImmediate(resolve))
        if (job.abort.signal.aborted || closed) throw cancelled()
        const bytes = await (options.gzip ?? platformGzip)(job.bytes, { maxOutputBytes: job.options.maxOutputBytes, signal: job.abort.signal })
        if (job.abort.signal.aborted || closed) throw cancelled()
        job.resolve(bytes)
      } catch (error) { job.reject(error) }
      finally {
        job.detach(); running.delete(job)
        if (!closed && waiting.length) start(waiting.shift()!)
        if (running.size === 0 && waiting.length === 0) overloadSpoken = false
        for (const wake of drainWakers.splice(0)) wake()
      }
    }).pipe(Effect.uninterruptible))
  }
  const gzip: StreamCodec = (bytes, codecOptions) => {
    if (closed || !scope.accepting || codecOptions.signal?.aborted) return Promise.reject(cancelled())
    if (bytes.length > STREAM_BLOCK_BYTES) return Promise.reject(new StreamObjectError("resource-limit", "Object compression block exceeded its byte budget."))
    if (full()) { speakOverload("refused"); return Promise.reject(new StreamObjectError("resource-busy", "Object compression is busy. Retry when active jobs finish.")) }
    const completion = Promise.withResolvers<Uint8Array>()
    const abort = new AbortController()
    const onAbort = () => {
      abort.abort()
      const index = waiting.indexOf(job)
      if (index !== -1) { waiting.splice(index, 1); job.detach(); job.reject(cancelled()) }
    }
    const job: Job = { bytes, options: codecOptions, abort, resolve: completion.resolve, reject: completion.reject, detach: () => codecOptions.signal?.removeEventListener("abort", onAbort) }
    codecOptions.signal?.addEventListener("abort", onAbort, { once: true })
    if (running.size < 2) start(job)
    else waiting.push(job)
    return completion.promise
  }
  /** A long-lived stream's block waits for the pool rather than losing its
   * transfer to a full queue; its object is already inside the encode budget. */
  const patient: StreamCodec = async (bytes, codecOptions) => {
    while (full()) {
      if (closed || codecOptions.signal?.aborted) throw cancelled()
      speakOverload("waiting")
      await new Promise<void>(resolve => {
        const wake = () => { codecOptions.signal?.removeEventListener("abort", wake); resolve() }
        drainWakers.push(wake)
        codecOptions.signal?.addEventListener("abort", wake, { once: true })
      })
    }
    return gzip(bytes, codecOptions)
  }
  return { gzip, patient, close: () => scope.close(), get activeJobs() { return running.size }, get pendingJobs() { return waiting.length } }
}

/** Publication only stores immutable object references. Serialization begins on pull.
 * Finish the current revision, then encode the newest pending one. */
export const createLatestObjectStream = (options: EncodeStreamObjectOptions & { onCancel?: () => void | Promise<void>; mapObject?: (value: unknown) => unknown } = {}) => {
  const abort = new AbortController()
  let pending: unknown, hasPending = false, cancelled = false
  let active: AsyncGenerator<Uint8Array> | undefined
  let wake: (() => void) | undefined
  let cancellation: Promise<void> | undefined
  const cancel = (): Promise<void> => {
    if (cancellation) return cancellation
    options.signal?.removeEventListener("abort", externalAbort)
    cancelled = true; abort.abort(); hasPending = false; pending = undefined; wake?.(); wake = undefined
    cancellation = (async () => { try { await active?.return(undefined) } finally { active = undefined; await options.onCancel?.() } })()
    return cancellation
  }
  const externalAbort = () => {
    void cancel().catch((error: unknown) => report("[tend] an object stream could not be cancelled after its signal aborted:", error))
  }
  options.signal?.addEventListener("abort", externalAbort, { once: true })
  if (options.signal?.aborted) externalAbort()
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        for (;;) {
          if (cancelled) { controller.close(); return }
          if (!active && hasPending) {
            const value = pending; pending = undefined; hasPending = false
            active = encodeStreamObject(options.mapObject ? options.mapObject(value) : value, { ...options, maxObjectBytes: options.maxObjectBytes ?? STREAM_BOARD_MAX_BYTES, signal: abort.signal })
          }
          if (active) {
            const next = await active.next()
            if (cancelled) { controller.close(); return }
            if (!next.done) { controller.enqueue(next.value); return }
            active = undefined; continue
          }
          await new Promise<void>(resolve => { wake = resolve })
          wake = undefined
        }
      } catch (error) {
        await cancel()
        if (error instanceof StreamObjectError) { controller.enqueue(encodeStreamObjectFailure(error)); controller.close() }
        else controller.error(error)
      }
    },
    async cancel() { options.signal?.removeEventListener("abort", externalAbort); await cancel() },
  }, { highWaterMark: 0 })
  return {
    stream,
    publish(value: unknown) { if (cancelled) return; pending = value; hasPending = true; wake?.() },
    cancel,
    get pendingObjects() { return hasPending ? 1 : 0 },
  }
}
