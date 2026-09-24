/**
 * One agent program's child, held properly and generically (SDK-03): spawn
 * custody, the LF-only JSONL splitter, frame fan-out, kill escalation, the
 * process group's retirement and a bounded drain. It knows no program's
 * vocabulary — a frame is `unknown` in and `unknown` out, and the transport
 * driver beside it (`transport-client.ts`) is what gives frames meaning.
 *
 * Framing law (M0, do not relitigate): `\n` is the ONLY delimiter — Node
 * readline also splits U+2028/U+2029, which are legal inside JSON strings —
 * with an optional trailing `\r` stripped and a 32 MiB bound per line.
 * An oversized line is a stream that lost its framing: the child is killed
 * rather than resynchronized by guesswork.
 *
 * Time is an injected dependency: every sleep this owner takes — the kill
 * escalation, the drain bound, the group's grace — runs on the `Timers` it
 * was handed, and every reading of the clock on the `now` beside it, so a
 * test fast-forwards them instead of waiting them out.
 */

import { Clock, Deferred, Duration, Effect, Exit, FiberId } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignCallback, foreignPromise, ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { withDeadline } from "../runtime/deadline"
import { reporterOf, type Report } from "../runtime/report"
import { realTimers, type Timers } from "../runtime/timers"
import { createFanout, type ReplayBudget, type ReplayRefusal } from "./fanout"
import { hostProcessGroupSignals, retireProcessGroup, type ProcessGroupBudget, type ProcessGroupLedger, type ProcessGroupSignals } from "./process-groups"

/* One JSON frame per line. A resumed session replays its whole transcript,
   and one tool result in it can run past a megabyte — that is a big line,
   not a corrupt stream. The bound is for a stream that has lost its framing
   (no newline ever comes), so it sits far above any honest frame. */
export const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const STDERR_TAIL_BYTES = 2_000
const KILL_ESCALATION_MS = 2_000
/** How long a closing owner waits for the child's exit before draining
 *  without it: the kill escalation plus the time a killed process takes to
 *  report. Custody of the exit itself stays with the exit observer. */
export const DRAIN_BOUND_MS = KILL_ESCALATION_MS + 3_000
/** How long the child's process group — everything it started — gets to
 *  disappear after SIGKILL before the drain reports a survivor (CS-08). */
const GROUP_KILL_GRACE_MS = 3_000

/** An agent program that cannot host a conversation — dead at boot, wrong
 *  transport, corrupt stream. The message is the user-facing sentence. */
export class ProgramRefusal extends Error {}

/** The exit with the program's last words: `ended`'s tail, if the readers
 *  drain within the bound, else the snapshot `exited` carried. Bounded
 *  because a grandchild holding the pipe open keeps `ended` from settling
 *  until the group is retired, and a caller who has not closed yet must not
 *  hang on it. */
export const drainedExit = (child: NdjsonChild, exit: ChildExit, options: { timers: Timers; drainBoundMs: number }): Promise<ChildExit> =>
  withDeadline(child.ended.catch(() => exit), { ms: options.drainBoundMs, timers: options.timers, expired: () => exit })

export type ChildSpawn = {
  executable: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
}

export type ChildExit = {
  code: number | null
  /** The last bytes of stderr — the honest note a dead child leaves. On
   *  `exited` it is what had arrived when the exit was observed; on `ended`
   *  it is the whole of it, the readers having drained. */
  stderrTail: string
}

/** The foreign process boundary; production always starts one Bun child. */
export type ChildProcess = Pick<Bun.Subprocess<"pipe", "pipe", "pipe">, "exited" | "kill"> & {
  /** The child's pid — its process group too, since the default spawn is
   *  detached. A foreign spawn without one is signalled alone. */
  pid?: number
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  stdin: Pick<Bun.Subprocess<"pipe", "pipe", "pipe">["stdin"], "write" | "flush" | "end">
}

export type NdjsonChild = {
  /** One frame, one line. A write after exit or during shutdown is dropped. */
  write(frame: unknown): void
  /** Fan-out of every parsed frame, in order. Frames before the first
   *  subscriber replay to it whole, bounded; past the bound the first
   *  subscriber is refused, never handed a truncated transcript. Answers a
   *  disposer. */
  frames(listener: (frame: unknown) => void): () => void
  /** Resolves exactly once, the moment the child's exit is observed. Its
   *  stderr tail is a snapshot; the program's last words may still be in
   *  the pipe. */
  readonly exited: Promise<ChildExit>
  /** The exit, once every frame the child wrote has been fanned out and
   *  every byte of stderr is in — the tail here is the one to speak. */
  readonly ended: Promise<ChildExit>
  kill(): void
  /** Joined resource cleanup, distinct from the immediate death notification. */
  readonly closed: Promise<void>
  close(): Promise<void>
}

export type ChildOptions = {
  scope: DaemonScope
  /** The foreign process boundary; production always starts one Bun child. */
  spawn?: (input: ChildSpawn) => ChildProcess
  /** The clock every wait here runs on; a test drives it by hand. */
  timers?: Timers
  /** The clock's reading, for Effect code under this owner that reads the
   *  time; wall time by default. A test hands the same manual clock's
   *  `now` beside its `timers`, so nothing under here runs on wall time. */
  now?: () => number
  /** The close's wait for the child's exit before it drains without it. */
  drainBoundMs?: number
  /** The bound on the frames held for the first subscriber. Production uses
   *  the shared replay budget; a test hands it a smaller one. */
  replayBudget?: ReplayBudget
  /** Where a cleanup failure no caller waits on is spoken; the daemon's stderr. */
  report?: Report
  /** The group's signals (the host's by default), the durable note a boot
   *  reaps the group by when this daemon died holding it, and the grace
   *  the group gets on the way out (CS-08). */
  processGroup?: { signals?: ProcessGroupSignals; ledger?: ProcessGroupLedger; budget?: ProcessGroupBudget }
}

/** An Effect clock over the injected seam, so a fiber's `Effect.sleep`,
 *  every schedule under it and every reading of the time run where the
 *  promise waits do: sleeps on `timers`, the time on `now`. `Timers` carries
 *  no reading of its own, so the reading is injected beside it; wall time
 *  is only the default. */
export const clockOf = (timers: Timers, now: () => number = Date.now): Clock.Clock => {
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

/**
 * Spawns the child and answers the moment it stands. No probe here: what
 * the child must say to be trusted is the transport's business, and the
 * driver asks it. A thrown `ProgramRefusal` means the program could not
 * start at all.
 */
export const spawnChild = async (spawn: ChildSpawn, options: ChildOptions): Promise<NdjsonChild> => {
  const report = reporterOf(options.report)
  const timers = options.timers ?? realTimers
  const clock = clockOf(timers, options.now)
  const onClock = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> => Effect.withClock(clock)(effect)
  const groupSignals = options.processGroup?.signals ?? hostProcessGroupSignals
  const ledger = options.processGroup?.ledger
  /** The note's write, once begun. A child can exit, close its own scope and
   *  retire its group while the note is still being written; the drain
   *  forgets the note only after this lands, or the late write outlives it. */
  let noted: Promise<void> = Promise.resolve()
  const groupBudget = options.processGroup?.budget ?? { termGraceMs: KILL_ESCALATION_MS, killGraceMs: GROUP_KILL_GRACE_MS }
  const drainBoundMs = options.drainBoundMs ?? DRAIN_BOUND_MS
  const acquired = Promise.withResolvers<ChildProcess | undefined>()
  const death = Promise.withResolvers<ChildExit>()
  const ended = Promise.withResolvers<ChildExit>()
  const closed = Promise.withResolvers<void>()
  void death.promise.catch(() => {})
  void ended.promise.catch(() => {})
  void closed.promise.catch(() => {})
  const killRequested = Promise.withResolvers<void>()
  const retireNow = Deferred.unsafeMake<void>(FiberId.none)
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
  /* Each reader's cancel memoizes itself and records its own failure, so
     the promise it answers never rejects: whoever triggers it owns nothing. */
  const readers = new Map<"stdout" | "stderr", { cancel(): Promise<void> }>()

  /* The child and everything it started are one process group; the group is
     what gets signalled, and the child alone only when there is no group. */
  const signalGroup = (signal: NodeJS.Signals | 0): boolean => {
    if (child?.pid === undefined) return false
    try { return groupSignals.signal(child.pid, signal) }
    catch { return false }
  }
  const kill = (): void => {
    if (killing || exitSettled || !child) return
    killing = true
    if (!signalGroup("SIGTERM")) { try { child.kill() } catch { /* The observed exit, not the signal, decides custody. */ } }
    killRequested.resolve()
  }
  const beginShutdown = () => {
    stopping = true
    kill()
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
  const scope = options.scope.child(() => {
    beginShutdown()
    queueMicrotask(() => { void scope.close().then(closed.resolve, closed.reject) })
  }, async () => {
    /* The drain waits for the exit — or for the bound to pass, so a child
       that ignores its kill cannot hold its owner; the exit observer below
       keeps custody of the exit itself. */
    const owned = await acquired.promise
    if (!owned) return
    const outcome = await withDeadline<{ kind: "exited" } | { kind: "failed"; error: unknown } | "bound">(
      death.promise.then(() => ({ kind: "exited" as const }), (error: unknown) => ({ kind: "failed" as const, error })),
      { ms: drainBoundMs, timers, expired: () => "bound" },
    )
    if (outcome === "bound") report("[tend] the agent program did not exit within the drain bound; draining without it:", new ForeignWorkUnjoinedError(drainBoundMs))
    /* The child's exit is not the group's: a shell it backgrounded is still
       in the group. The group is retired whole before this close resolves;
       a survivor is reported and its note kept for the next boot to reap. */
    if (owned.pid !== undefined) {
      Deferred.unsafeDone(retireNow, Exit.void)
      const fate = await retired.promise
      if (fate === "gone") { if (ledger) { await noted; await ledger.forget().catch((error: unknown) => report("[tend] the process group note could not be removed; the next boot will find its group gone:", error)) } }
      else if (fate === "survived") report(`[tend] the agent program's process group ${String(owned.pid)} survived SIGKILL; something it started is still running:`, new ForeignWorkUnjoinedError(groupBudget.termGraceMs + groupBudget.killGraceMs))
      else report(`[tend] the agent program's process group ${String(owned.pid)} was not retired; the daemon stopped before its grace ran out, and its note stands for the next boot:`, new Error("The process group retirement was interrupted."))
    }
    if (outcome !== "bound" && outcome.kind === "failed") throw outcome.error
  })
  const writes = scope.child()
  scope.own(async () => {
    await writes.close()
    await Promise.all([stdout, stderr])
    await stdinEnd
    if (failures.size) throw new AggregateError([...failures.values()], "The agent program's IO did not close cleanly.")
  })
  scope.runFork(onClock(Effect.zipRight(Effect.promise(() => killRequested.promise),
    Effect.zipRight(Effect.sleep(KILL_ESCALATION_MS), Effect.sync(() => {
      if (!exitSettled && !signalGroup("SIGKILL")) { try { child?.kill(9) } catch { /* Custody still requires observed exit. */ } }
    })))))
  /* The group's retirement is a fiber this scope owns: forked now, woken by
     the drain once the exit has been waited on, and interruptible — a daemon
     stopping hard cuts its grace short and says so instead of sitting it out. */
  scope.runFork(onClock(Effect.zipRight(Deferred.await(retireNow), Effect.suspend(() =>
    child?.pid === undefined ? Effect.succeed("gone" as const)
      : retireProcessGroup(child.pid, groupSignals, groupBudget).pipe(Effect.catchAllDefect(error => {
        report("[tend] the agent program's process group could not be signalled:", error)
        return Effect.succeed("survived" as const)
      }))))))
    .addObserver(exit => retired.resolve(Exit.isSuccess(exit) ? exit.value : "interrupted"))

  /* The tail is read when each exit promise settles, not once: `exited`
     speaks the moment the exit is observed, and the stderr reader may still
     be draining the program's last words — `ended` reads them again. */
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
      /* The program's side of the boundary: an unparseable line is skipped,
         not fatal — a partial write at exit must not take the transcript. */
      return
    }
    const refusal = frameFanout.push(frame)
    if (refusal !== undefined && frameRefusal === undefined) {
      frameRefusal = refusal
      report(`[tend] ${refusal.message}`, refusal)
      kill()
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
        if (!stopping && !killing && !exitSettled) { recordFailure(name, error); kill() }
      } finally {
        await cancel()
        try { reader?.releaseLock() } catch (error) { recordFailure(name, error) }
        readers.delete(name)
        completed.resolve()
      }
    }, "settled").pipe(Effect.uninterruptible))
    return completed.promise
  }

  // LF alone delimits lines; a corrupt line stops parsing and retires its child.
  const stdout = pump("stdout", async reader => {
    const decoder = new TextDecoder()
    let buffered = "", corrupt = false
    const corrupted = () => {
      corrupt = true
      stderrChunks.push("[tend] a stream line exceeded 32 MiB; killing the agent program")
      kill()
    }
    read: for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
      let newline = buffered.indexOf("\n")
      while (newline !== -1) {
        let line = buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        if (line.endsWith("\r")) line = line.slice(0, -1)
        if (Buffer.byteLength(line) > MAX_STREAM_LINE_BYTES) { corrupted(); break read }
        if (line !== "") receive(line)
        newline = buffered.indexOf("\n")
      }
      if (Buffer.byteLength(buffered) > MAX_STREAM_LINE_BYTES) { corrupted(); break }
    }
    if (!corrupt) {
      buffered += decoder.decode()
      if (buffered !== "" && Buffer.byteLength(buffered) <= MAX_STREAM_LINE_BYTES) receive(buffered)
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
      beginShutdown()
    }
    await Promise.all([stdout, stderr])
    death.promise.then(exit => ended.resolve({ code: exit.code, stderrTail: stderrTail() }), ended.reject)
    // Do not join our own scope from one of its fibers; the memoized close
    // reports to `closed`, which the driver awaits.
    void scope.close().then(closed.resolve, closed.reject)
  }, "settled").pipe(Effect.uninterruptible))

  const write = (frame: unknown): void => {
    if (!scope.accepting || !child || exitSettled) return
    const flushed = Promise.withResolvers<void>()
    writes.runFork(Effect.promise(() => flushed.promise).pipe(Effect.uninterruptible))
    const failed = (error: unknown) => {
      /* EPIPE is the child's death arriving through stdin before the exit
         observer sees it — under load, a write can land after the process
         is gone and before its exit is observed. The exit is the fact
         reported, with its code and last words; the broken pipe is not a
         failure of its own. Anything else is. */
      if ((error as NodeJS.ErrnoException)?.code !== "EPIPE") recordFailure("stdin", error)
      kill()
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
    kill,
    close: () => scope.close(),
  }
  try {
    /* Detached: the child leads a process group of its own (the daemon has
       no controlling terminal for it to lose), so its whole tree is one unit. */
    child = (options.spawn ?? (input => Bun.spawn([input.executable, ...input.args], {
      cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true,
    })))(spawn)
    acquired.resolve(child)
    if (ledger && child.pid !== undefined) {
      noted = ledger.record(child.pid).catch((error: unknown) =>
        report("[tend] the process group note could not be written; a daemon crash would leave this conversation's processes unreaped:", error))
      await noted
    }
    if (!scope.accepting) beginShutdown()
  } catch (error) {
    acquired.resolve(undefined)
    await scope.close()
    throw new ProgramRefusal(`The agent program could not start: ${error instanceof Error ? error.message : String(error)}.`)
  }
  return owner
}
