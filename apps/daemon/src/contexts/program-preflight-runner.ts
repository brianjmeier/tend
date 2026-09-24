import type { CommandResult, CommandRunner } from "../../../../packages/tend/src/terminals"
import { stopByLadder } from "../runtime/disposable-subprocess"
import { realTimers, type Timers } from "../runtime/timers"

export const VERSION_PROBE_TIMEOUT_MS = 2_000
export const VERSION_PROBE_OUTPUT_LIMIT = 64 * 1024
export const VERSION_PROBE_CANCEL_BOUND_MS = 1_000

export type VersionProbeProcess = {
  readonly exited: Promise<number>
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  kill(signal: "SIGTERM" | "SIGKILL"): void
}

export type VersionProbeSpawn = (
  argv: string[],
  options: {
    readonly env: Record<string, string | undefined>
    readonly cwd?: string
    readonly stdin: "ignore"
    readonly stdout: "pipe"
    readonly stderr: "pipe"
  },
) => VersionProbeProcess

type BoundedReader = {
  readonly name: string
  readonly text: Promise<string>
  failure(): unknown
  cancel(): Promise<unknown>
}

const CANCEL_BOUNDARY = Symbol("cancelBoundary")

const spawnWithBun: VersionProbeSpawn = (argv, options) => Bun.spawn(argv, options)

/** The probe's environment: exactly the one handed in, when a caller has
 *  captured one (a program's own launch environment), else the daemon's
 *  inherited one with the PATH a spawn searches. */
const environmentFor = (
  path: string | undefined,
  environment: Readonly<Record<string, string>> | undefined,
): Record<string, string | undefined> => {
  if (environment !== undefined) return { ...environment }
  return path === undefined ? { ...process.env } : { ...process.env, PATH: path }
}

const cancelledError = (): Error =>
  new Error("The version probe was cancelled before it finished.")

const timedOutError = (timeoutMs: number): Error =>
  new Error(`The version probe exceeded its ${timeoutMs} ms budget.`)

const overflowError = (limitBytes: number): Error =>
  new Error(`The version probe wrote more than ${limitBytes} bytes of output.`)

const unreapedError = (): Error =>
  new Error("The version probe could not be reaped after its stop.")

const cancelBoundError = (streamName: string, boundMs: number): Error =>
  new Error(`The version probe's ${streamName} stream did not cancel within ${boundMs} ms.`)

const aggregateError = (failures: readonly unknown[]): AggregateError =>
  new AggregateError([...failures], "The version probe failed and its cleanup did not finish cleanly.")

const combine = (primary: unknown, cleanup: readonly unknown[]): unknown => {
  if (cleanup.length === 0) return primary
  if (primary instanceof AggregateError) return aggregateError([...primary.errors, ...cleanup])
  return aggregateError([primary, ...cleanup])
}

const readBounded = (
  stream: ReadableStream<Uint8Array>,
  limitBytes: number,
  onOverflow: () => void,
  name: string,
): BoundedReader => {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  const cancelGate = Promise.withResolvers<void>()
  let text = ""
  let bytesRead = 0
  let readFailure: unknown
  let isCancelled = false
  const consumed = (async (): Promise<void> => {
    try {
      for (;;) {
        const read = await Promise.race([
          reader.read(),
          cancelGate.promise.then((): ReadableStreamReadResult<Uint8Array> => ({ done: true, value: undefined })),
        ])
        if (isCancelled || read.done) break
        const chunk = read.value
        if (chunk === undefined) break
        const remaining = limitBytes - bytesRead
        if (remaining <= 0) {
          onOverflow()
          break
        }
        const kept = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
        text += decoder.decode(kept, { stream: true })
        bytesRead += kept.byteLength
        if (chunk.byteLength > remaining) {
          onOverflow()
          break
        }
      }
    } catch (error) {
      if (!isCancelled) readFailure = error
    }
    text += decoder.decode()
  })()
  return {
    name,
    text: consumed.then(() => text),
    failure: () => readFailure,
    cancel: async (): Promise<unknown> => {
      if (isCancelled) return undefined
      isCancelled = true
      cancelGate.resolve()
      try {
        await reader.cancel()
        return undefined
      } catch (error) {
        return error
      }
    },
  }
}

const firstFailure = (readers: readonly BoundedReader[]): unknown => {
  for (const reader of readers) {
    const failure = reader.failure()
    if (failure !== undefined) return failure
  }
  return undefined
}

const boundCancel = async (
  reader: BoundedReader,
  timers: Timers,
  boundMs: number,
): Promise<unknown> => {
  const expired = Promise.withResolvers<void>()
  const handle = timers.setTimeout(() => { expired.resolve() }, boundMs)
  try {
    const cancelled = await Promise.race([
      reader.cancel(),
      expired.promise.then(() => CANCEL_BOUNDARY),
    ])
    if (cancelled === CANCEL_BOUNDARY) return cancelBoundError(reader.name, boundMs)
    return cancelled
  } finally {
    timers.clearTimeout(handle)
  }
}

const stopProbe = async (
  child: VersionProbeProcess,
  readers: readonly BoundedReader[],
  sleep: (milliseconds: number) => Promise<void>,
  timers: Timers,
): Promise<readonly unknown[]> => {
  const failures: unknown[] = []
  let reapingFailure: unknown
  void child.exited.then(
    () => undefined,
    (error: unknown) => { reapingFailure = error },
  )
  const kill = (signal: "SIGTERM" | "SIGKILL"): void => {
    try {
      child.kill(signal)
    } catch (error) {
      failures.push(error)
    }
  }
  let didReap = false
  try {
    didReap = await stopByLadder(kill, child.exited, { sleep })
  } catch (error) {
    failures.push(error)
  }
  for (const reader of readers) {
    const cancelFailure = await boundCancel(reader, timers, VERSION_PROBE_CANCEL_BOUND_MS)
    if (cancelFailure !== undefined) failures.push(cancelFailure)
    await reader.text
    const readFailure = reader.failure()
    if (readFailure !== undefined) failures.push(readFailure)
  }
  if (!didReap) failures.push(reapingFailure === undefined ? unreapedError() : reapingFailure)
  return failures
}

export const createVersionProbeRunner = (options: {
  readonly path?: string
  /** The whole environment the probe runs with, instead of the daemon's. */
  readonly environment?: Readonly<Record<string, string>>
  /** The directory the probe runs in, instead of the daemon's. */
  readonly cwd?: string
  readonly signal?: AbortSignal
  readonly timers?: Timers
  readonly timeoutMs?: number
  readonly outputLimitBytes?: number
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly spawn?: VersionProbeSpawn
} = {}): CommandRunner => {
  const timers = options.timers ?? realTimers
  const timeoutMs = options.timeoutMs ?? VERSION_PROBE_TIMEOUT_MS
  const outputLimitBytes = options.outputLimitBytes ?? VERSION_PROBE_OUTPUT_LIMIT
  const signal = options.signal
  const spawn = options.spawn ?? spawnWithBun
  const sleep = options.sleep ?? ((milliseconds: number): Promise<void> =>
    new Promise((resolve) => { timers.setTimeout(() => resolve(), milliseconds) }))
  return {
    run: async (argv: readonly string[]): Promise<CommandResult> => {
      if (signal !== undefined && signal.aborted) throw cancelledError()
      const child = spawn([...argv], {
        env: environmentFor(options.path, options.environment),
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      })
      const readers: BoundedReader[] = []
      let failure: unknown
      let stopping: Promise<readonly unknown[]> | undefined
      const stopped = Promise.withResolvers<readonly unknown[]>()
      const requestStop = (error: unknown): Promise<readonly unknown[]> => {
        if (failure === undefined) failure = error
        if (stopping === undefined) {
          stopping = stopProbe(child, readers, sleep, timers).then((cleanup) => {
            stopped.resolve(cleanup)
            return cleanup
          })
        }
        return stopping
      }
      readers.push(readBounded(child.stdout, outputLimitBytes, () => { requestStop(overflowError(outputLimitBytes)) }, "stdout"))
      readers.push(readBounded(child.stderr, outputLimitBytes, () => { requestStop(overflowError(outputLimitBytes)) }, "stderr"))
      const onAbort = (): void => { requestStop(cancelledError()) }
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort, { once: true })
        if (signal.aborted) requestStop(cancelledError())
      }
      const timer = timers.setTimeout(() => { requestStop(timedOutError(timeoutMs)) }, timeoutMs)
      const normal = (async (): Promise<CommandResult | undefined> => {
        try {
          const exitCode = await child.exited
          const stdout = await readers[0]!.text
          const stderr = await readers[1]!.text
          if (failure !== undefined) return undefined
          return { exitCode, stdout, stderr }
        } catch (error) {
          requestStop(error)
          return undefined
        }
      })()
      let raced: CommandResult | undefined
      try {
        raced = await Promise.race([normal, stopped.promise.then((): undefined => undefined)])
      } finally {
        if (signal !== undefined) signal.removeEventListener("abort", onAbort)
        timers.clearTimeout(timer)
      }
      if (failure !== undefined) {
        const cleanup = await requestStop(failure)
        throw combine(failure, cleanup)
      }
      const readFailure = firstFailure(readers)
      if (readFailure !== undefined) {
        const cleanup = await requestStop(readFailure)
        throw combine(readFailure, cleanup)
      }
      if (raced === undefined) throw new Error("The version probe produced no result.")
      return raced
    },
  }
}
