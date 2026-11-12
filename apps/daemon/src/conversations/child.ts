
import { Clock, Deferred, Duration, Effect, Exit, FiberId } from "effect"
import type { DaemonScope, StopReason } from "../runtime/daemon-runtime"
import { foreignCallback, foreignPromise, ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { armDeadline, withDeadline } from "../runtime/deadline"
import { reporterOf, type Report } from "../runtime/report"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import type { Timers } from "../runtime/timers"
import { directoryExists, spawnInFolder } from "../runtime/spawn-folder"
import { createFanout, type ReplayBudget, type ReplayRefusal } from "./fanout"
import { hostProcessGroupSignals, retireProcessGroupWithin, type ProcessGroupBudget, type ProcessGroupLedger, type ProcessGroupSignals } from "./process-groups"

export const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const STDERR_TAIL_BYTES = 2_000

export type ChildStopBounds = {
  readonly killEscalationMs: number
  readonly drainBoundMs: number
  readonly group: ProcessGroupBudget
}

export const CHILD_STOP_BOUNDS: Readonly<Record<StopReason, ChildStopBounds>> = {
  ordinary: { killEscalationMs: 2_000, drainBoundMs: 5_000, group: { termGraceMs: 2_000, killGraceMs: 3_000 } },
  shutdown: {
    killEscalationMs: OWNER_STOP_BOUND_MS * 0.4,
    drainBoundMs: OWNER_STOP_BOUND_MS * 0.6,
    group: { termGraceMs: OWNER_STOP_BOUND_MS * 0.2, killGraceMs: OWNER_STOP_BOUND_MS * 0.2 },
  },
}

export class ProgramRefusal extends Error {}

export const drainedExit = (child: NdjsonChild, exit: ChildExit, options: { timers: Timers; drainBoundMs: number }): Promise<ChildExit> =>
  withDeadline(child.ended.catch(() => exit), { ms: options.drainBoundMs, timers: options.timers, expired: () => exit })

export type ChildSpawn = {
  executable: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
}

const spawnChildProgram = (input: ChildSpawn): ChildProcess => {
  const launch = () => Bun.spawn([input.executable, ...input.args], {
    cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true,
  })
  if (input.cwd === undefined) return launch()
  return spawnInFolder({ cwd: input.cwd, role: "working folder", folderExists: directoryExists, spawn: launch })
}

export type ChildExit = {
  code: number | null
  stderrTail: string
}

export type ChildProcess = Pick<Bun.Subprocess<"pipe", "pipe", "pipe">, "exited" | "kill"> & {
  pid?: number
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  stdin: Pick<Bun.Subprocess<"pipe", "pipe", "pipe">["stdin"], "write" | "flush" | "end">
}

export type NdjsonChild = {
  write(frame: unknown): void
  frames(listener: (frame: unknown) => void): () => void
  readonly exited: Promise<ChildExit>
  readonly ended: Promise<ChildExit>
  /** The program's process id once it is spawned. */
  pid(): number | null
  kill(): void
  readonly closed: Promise<void>
  close(): Promise<void>
}

export type ChildOptions = {
  scope: DaemonScope
  spawn?: (input: ChildSpawn) => ChildProcess
  timers: Timers
  now: () => number
  replayBudget?: ReplayBudget
  report?: Report
  processGroup?: { signals?: ProcessGroupSignals; ledger?: ProcessGroupLedger }
}

export const clockOf = (timers: Timers, now: () => number): Clock.Clock => {
  return {
    [Clock.ClockTypeId]: Clock.ClockTypeId,
    currentTimeMillis: Effect.sync(now),
    unsafeCurrentTimeMillis: now,
    currentTimeNanos: Effect.sync(() => BigInt(now()) * 1_000_000n),
    unsafeCurrentTimeNanos: () => BigInt(now()) * 1_000_000n,
    sleep: (duration) => foreignCallback<void>((settle) => {
      const handle = timers.setTimeout(() => settle.succeed(undefined), Duration.toMillis(duration))
      return () => timers.clearTimeout(handle)
    }).pipe(Effect.orDie),
  }
}

export const spawnChild = async (spawn: ChildSpawn, options: ChildOptions): Promise<NdjsonChild> => {
  const report = reporterOf(options.report)
  const timers = options.timers
  const clock = clockOf(timers, options.now)
  const onClock = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> => Effect.withClock(clock)(effect)
  const groupSignals = options.processGroup?.signals ?? hostProcessGroupSignals
  const ledger = options.processGroup?.ledger
  let noted: Promise<void> = Promise.resolve()
  const acquired = Promise.withResolvers<ChildProcess | undefined>()
  const death = Promise.withResolvers<ChildExit>()
  const ended = Promise.withResolvers<ChildExit>()
  const closed = Promise.withResolvers<void>()
  void death.promise.catch(() => {})
  void ended.promise.catch(() => {})
  void closed.promise.catch(() => {})
  const killRequested = Promise.withResolvers<ChildStopBounds>()
  const retireNow = Deferred.unsafeMake<ChildStopBounds>(FiberId.none)
  const retired = Promise.withResolvers<"gone" | "survived" | "interrupted">()
  const stderrChunks: string[] = []
  let stderrBytes = 0
  let child: ChildProcess | undefined
  let stopping = false, exitSettled = false, killing = false
  let stdinEnd: Promise<void> | undefined
  const frameFanout = createFanout<unknown>(options.replayBudget)
  let frameRefusal: ReplayRefusal | undefined
  const failures = new Map<"stdout" | "stderr" | "stdin", unknown>()
  const recordFailure = (name: "stdout" | "stderr" | "stdin", error: unknown) => {
    const previous = failures.get(name)
    if (previous !== error) failures.set(name, previous === undefined ? error : new AggregateError([previous, error], `The agent program's ${name} failed before cleanup completed.`))
  }
  const readers = new Map<"stdout" | "stderr", { cancel(): Promise<void> }>()

  const tightened = Deferred.unsafeMake<void>(FiberId.none)
  const onTightened = new Set<() => void>()
  let isTightened = false
  const stopListening = options.scope.onShutdown(() => {
    isTightened = true
    Deferred.unsafeDone(tightened, Exit.void)
    for (const tighten of onTightened) tighten()
    onTightened.clear()
  })
  void closed.promise.then(stopListening, stopListening)
  const boundsNow = (bounds: ChildStopBounds): ChildStopBounds => isTightened ? CHILD_STOP_BOUNDS.shutdown : bounds
  const graceOf = (bounds: ChildStopBounds, pick: (bounds: ChildStopBounds) => number): Effect.Effect<void> => {
    const shutdownGrace = Effect.sleep(Duration.millis(pick(CHILD_STOP_BOUNDS.shutdown)))
    if (bounds === CHILD_STOP_BOUNDS.shutdown) return shutdownGrace
    return Effect.race(Effect.sleep(Duration.millis(pick(bounds))), Effect.zipRight(Deferred.await(tightened), shutdownGrace))
  }
  const drainBoundOf = (bounds: ChildStopBounds): { readonly spent: Promise<number>; release(): void } => {
    const spent = Promise.withResolvers<number>()
    const arm = (ms: number) => armDeadline({ ms, timers }, () => spent.resolve(ms))
    const armed = [arm(bounds.drainBoundMs)]
    const tighten = () => { armed.push(arm(CHILD_STOP_BOUNDS.shutdown.drainBoundMs)) }
    if (bounds !== CHILD_STOP_BOUNDS.shutdown) {
      if (isTightened) tighten()
      else onTightened.add(tighten)
    }
    return {
      spent: spent.promise,
      release: () => {
        onTightened.delete(tighten)
        for (const deadline of armed) deadline.release()
      },
    }
  }

  const signalGroup = (signal: NodeJS.Signals | 0): boolean => {
    if (child?.pid === undefined) return false
    try { return groupSignals.signal(child.pid, signal) }
    catch { return false }
  }
  const kill = (bounds: ChildStopBounds): void => {
    if (killing || exitSettled || !child) return
    killing = true
    if (!signalGroup("SIGTERM")) { try { child.kill() } catch {  } }
    killRequested.resolve(bounds)
  }
  const beginShutdown = (bounds: ChildStopBounds) => {
    stopping = true
    kill(bounds)
    frameFanout.clear()
    for (const [name, reader] of readers) void reader.cancel().catch((error: unknown) => recordFailure(name, error))
    if (child && stdinEnd === undefined) {
      try { stdinEnd = Promise.resolve(child.stdin.end()).then(() => {}) }
      catch (error) { stdinEnd = Promise.reject(error) }
      stdinEnd = stdinEnd.catch(error => {
        if ((error as NodeJS.ErrnoException)?.code !== "EPIPE") recordFailure("stdin", error)
      })
    }
  }
  let stopBounds: ChildStopBounds | undefined
  const scope = options.scope.child((reason) => {
    stopBounds = CHILD_STOP_BOUNDS[reason]
    beginShutdown(stopBounds)
    queueMicrotask(() => { void scope.close().then(closed.resolve, closed.reject) })
  }, async (reason) => {
    const owned = await acquired.promise
    if (!owned) return
    const bounds = CHILD_STOP_BOUNDS[reason]
    const drainBound = drainBoundOf(bounds)
    const outcome = await Promise.race([
      death.promise.then(() => ({ kind: "exited" as const }), (error: unknown) => ({ kind: "failed" as const, error })),
      drainBound.spent.then(ms => ({ kind: "bound" as const, ms })),
    ]).finally(drainBound.release)
    if (outcome.kind === "bound") report("[tend] the agent program did not exit within the drain bound; draining without it:", new ForeignWorkUnjoinedError(outcome.ms))
    if (owned.pid !== undefined) {
      Deferred.unsafeDone(retireNow, Exit.succeed(bounds))
      const fate = await retired.promise
      const { group } = boundsNow(bounds)
      if (fate === "gone") { if (ledger) { await noted; await ledger.forget().catch((error: unknown) => report("[tend] the process group note could not be removed; the next boot will find its group gone:", error)) } }
      else if (fate === "survived") report(`[tend] the agent program's process group ${String(owned.pid)} survived SIGKILL; something it started is still running:`, new ForeignWorkUnjoinedError(group.termGraceMs + group.killGraceMs))
      else report(`[tend] the agent program's process group ${String(owned.pid)} was not retired; the daemon stopped before its grace ran out, and its note stands for the next boot:`, new Error("The process group retirement was interrupted."))
    }
    if (outcome.kind === "failed") throw outcome.error
  })
  const writes = scope.child()
  scope.own(async () => {
    await writes.close()
    await Promise.all([stdout, stderr])
    await stdinEnd
    if (failures.size) throw new AggregateError([...failures.values()], "The agent program's IO did not close cleanly.")
  })
  scope.runFork(onClock(Effect.flatMap(Effect.promise(() => killRequested.promise),
    bounds => Effect.zipRight(graceOf(bounds, ({ killEscalationMs }) => killEscalationMs), Effect.sync(() => {
      if (!exitSettled && !signalGroup("SIGKILL")) { try { child?.kill(9) } catch {  } }
    })))))
  scope.runFork(onClock(Effect.flatMap(Deferred.await(retireNow), bounds => Effect.suspend(() =>
    child?.pid === undefined ? Effect.succeed("gone" as const)
      : retireProcessGroupWithin(child.pid, groupSignals, {
        term: graceOf(bounds, ({ group }) => group.termGraceMs),
        kill: graceOf(bounds, ({ group }) => group.killGraceMs),
      }).pipe(Effect.catchAllDefect(error => {
        report("[tend] the agent program's process group could not be signalled:", error)
        return Effect.succeed("survived" as const)
      }))))))
    .addObserver(exit => retired.resolve(Exit.isSuccess(exit) ? exit.value : "interrupted"))

  const stderrTail = () => stderrChunks.join("").slice(-STDERR_TAIL_BYTES)
  const settleExit = (code: number | null): void => {
    if (exitSettled) return
    exitSettled = true
    death.resolve({ code, stderrTail: stderrTail() })
  }
  const receive = (line: string): void => {
    let frame: unknown
    try {
      frame = JSON.parse(line)
    } catch {
      return
    }
    const refusal = frameFanout.push(frame)
    if (refusal !== undefined && frameRefusal === undefined) {
      frameRefusal = refusal
      report(`[tend] ${refusal.message}`, refusal)
      kill(CHILD_STOP_BOUNDS.ordinary)
    }
  }

  const pump = (name: "stdout" | "stderr", consume: (reader: ReadableStreamDefaultReader<Uint8Array>) => Promise<void>) => {
    const completed = Promise.withResolvers<void>()
    scope.runFork(foreignPromise(async () => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      let cancellation: Promise<void> | undefined
      const cancel = () => cancellation ??= Promise.resolve().then(() => reader?.cancel()).catch(error => { recordFailure(name, error) })
      try {
        const owned = await acquired.promise
        if (!owned) return
        reader = owned[name].getReader()
        readers.set(name, { cancel })
        if (stopping) await cancel()
        await consume(reader)
      } catch (error) {
        if (!stopping && !killing && !exitSettled) { recordFailure(name, error); kill(CHILD_STOP_BOUNDS.ordinary) }
      } finally {
        await cancel()
        try { reader?.releaseLock() } catch (error) { recordFailure(name, error) }
        readers.delete(name)
        completed.resolve()
      }
    }, "settled").pipe(Effect.uninterruptible))
    return completed.promise
  }

  const stdout = pump("stdout", async reader => {
    const decoder = new TextDecoder()
    let pieces: string[] = [], pendingBytes = 0, corrupt = false
    const corrupted = () => {
      corrupt = true
      stderrChunks.push("[tend] a stream line exceeded 32 MiB; killing the agent program")
      kill(CHILD_STOP_BOUNDS.ordinary)
    }
    const hold = (piece: string): void => {
      pieces.push(piece)
      pendingBytes += Buffer.byteLength(piece)
    }
    const takeLine = (): string => {
      const line = pieces.join("")
      pieces = []
      pendingBytes = 0
      return line
    }
    read: for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      let text = decoder.decode(value, { stream: true })
      let newline = text.indexOf("\n")
      while (newline !== -1) {
        hold(text.slice(0, newline))
        text = text.slice(newline + 1)
        if (pendingBytes > MAX_STREAM_LINE_BYTES) { corrupted(); break read }
        let line = takeLine()
        if (line.endsWith("\r")) line = line.slice(0, -1)
        if (line !== "") receive(line)
        newline = text.indexOf("\n")
      }
      hold(text)
      if (pendingBytes > MAX_STREAM_LINE_BYTES) { corrupted(); break }
    }
    if (!corrupt) {
      hold(decoder.decode())
      if (pendingBytes > 0 && pendingBytes <= MAX_STREAM_LINE_BYTES) receive(takeLine())
    }
  })
  const stderr = pump("stderr", async reader => {
    const decoder = new TextDecoder()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const text = decoder.decode(value, { stream: true })
      stderrChunks.push(text)
      stderrBytes += text.length
      while (stderrBytes > STDERR_TAIL_BYTES * 4 && stderrChunks.length > 1) stderrBytes -= stderrChunks.shift()!.length
    }
  })
  scope.runFork(foreignPromise(async () => {
    const owned = await acquired.promise
    if (!owned) return
    try { settleExit(await owned.exited) }
    catch (error) {
      death.reject(error)
      beginShutdown(CHILD_STOP_BOUNDS.ordinary)
    }
    await Promise.all([stdout, stderr])
    death.promise.then(exit => ended.resolve({ code: exit.code, stderrTail: stderrTail() }), ended.reject)
    void scope.close().then(closed.resolve, closed.reject)
  }, "settled").pipe(Effect.uninterruptible))

  const write = (frame: unknown): void => {
    if (!scope.accepting || !child || exitSettled) return
    const flushed = Promise.withResolvers<void>()
    writes.runFork(Effect.promise(() => flushed.promise).pipe(Effect.uninterruptible))
    const failed = (error: unknown) => {
      if ((error as NodeJS.ErrnoException)?.code !== "EPIPE") recordFailure("stdin", error)
      kill(CHILD_STOP_BOUNDS.ordinary)
      flushed.resolve()
    }
    try {
      child.stdin.write(`${JSON.stringify(frame)}\n`)
      Promise.resolve(child.stdin.flush()).then(() => flushed.resolve(), failed)
    } catch (error) { failed(error) }
  }

  const owner: NdjsonChild = {
    write,
    frames: listener => {
      if (frameRefusal !== undefined) throw frameRefusal
      if (!scope.accepting) return () => {}
      return frameFanout.subscribe(listener)
    },
    exited: death.promise,
    ended: ended.promise,
    closed: closed.promise,
    pid: () => child?.pid ?? null,
    kill: () => kill(CHILD_STOP_BOUNDS.ordinary),
    close: () => scope.close(),
  }
  try {
    child = (options.spawn ?? spawnChildProgram)(spawn)
    acquired.resolve(child)
    if (ledger && child.pid !== undefined) {
      noted = ledger.record(child.pid).catch((error: unknown) =>
        report("[tend] the process group note could not be written; a daemon crash would leave this conversation's processes unreaped:", error))
      await noted
    }
    if (!scope.accepting) beginShutdown(stopBounds ?? CHILD_STOP_BOUNDS.ordinary)
  } catch (error) {
    acquired.resolve(undefined)
    await scope.close()
    throw new ProgramRefusal(`The agent program could not start: ${error instanceof Error ? error.message : String(error)}.`)
  }
  return owner
}
