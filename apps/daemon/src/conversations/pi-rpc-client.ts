/**
 * One `pi --mode rpc` child, held properly: spawn custody, the LF-only
 * JSONL splitter, request/response correlation, event fan-out, and the
 * version probe that refuses speakably rather than limping on an old pi.
 *
 * The shapes here are typed locally, on purpose. pi ships TypeScript
 * libraries; importing them would let a pi upgrade reach into the daemon's
 * type graph. Tend types what it sends exactly and reads what arrives
 * tolerantly — events carry fields we do not know, and that is pi's right.
 * This is the opposite posture from Tend's own wire, where unknown keys are
 * refused: pi's side of the boundary is somebody else's protocol.
 *
 * Framing law (M0, do not relitigate): `\n` is the ONLY delimiter — Node
 * readline also splits U+2028/U+2029, which are legal inside JSON strings —
 * with an optional trailing `\r` stripped and a 32 MiB bound per line.
 * An oversized line is a stream that lost its framing: the child is killed
 * rather than resynchronized by guesswork.
 */

import { Deferred, Effect, Exit, FiberId } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { CONVERSATION_PROBE_TIMEOUT_MS } from "./timeouts"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { withDeadline } from "../runtime/deadline"
import { reporterOf } from "../runtime/report"
import { hostProcessGroupSignals, retireProcessGroup, type ProcessGroupBudget, type ProcessGroupLedger, type ProcessGroupSignals } from "./process-groups"

/* One JSON event per line. A resumed session replays its whole transcript,
   and one tool result in it can run past a megabyte — that is a big line,
   not a corrupt stream. The bound is for a stream that has lost its framing
   (no newline ever comes), so it sits far above any honest event. */
const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const STDERR_TAIL_BYTES = 2_000
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
const KILL_ESCALATION_MS = 2_000
/** How long a closing client waits for pi's exit before draining its requests
 *  without it: the kill escalation plus the time a killed process takes to
 *  report. Custody of the exit itself stays with the exit observer. */
const DRAIN_BOUND_MS = KILL_ESCALATION_MS + 3_000
/** How long pi's process group — everything it started — gets to disappear
 *  after SIGKILL before the drain reports a survivor (CS-08). Linux keeps a
 *  killed group present until its zombies are collected, measured ~2 s. */
const GROUP_KILL_GRACE_MS = 3_000
const REPLAY_CAP = 1_000

/** The read-only commands the probe requires — every read the daemon's
 *  verbs and the panel's floor depend on. `get_entries` marks the modern
 *  surface (it arrived with `agent_settled` and the durable cursor, 0.80.3,
 *  well past images on steer/follow_up, 0.52); a pi that lacks any of these
 *  cannot host a Tend conversation, and finding that out at spawn beats
 *  finding it out mid-conversation. Mutating commands are deliberately not
 *  probed: a probe must not change anything. */
export const REQUIRED_PI_COMMANDS = Object.freeze([
  "get_state",
  "get_entries",
  "get_session_stats",
  "get_commands",
  "get_available_models",
  "get_available_thinking_levels",
] as const)

// ---------------------------------------------------------------------------
// What Tend says to pi — exact.
// ---------------------------------------------------------------------------

export type PiImage = { type: "image"; data: string; mimeType: string }

export type PiCommand =
  | {
      type: "prompt"
      message: string
      images?: PiImage[]
      /** Required by pi when a turn is already streaming. */
      streamingBehavior?: "steer" | "followUp"
    }
  | { type: "steer"; message: string }
  | { type: "follow_up"; message: string }
  | { type: "abort" }
  | { type: "get_state" }
  | { type: "get_messages" }
  | { type: "get_entries"; since?: string }
  | { type: "get_session_stats" }
  | { type: "get_commands" }
  | { type: "get_available_models" }
  | { type: "get_available_thinking_levels" }
  | { type: "set_model"; provider: string; modelId: string }
  | { type: "cycle_model" }
  | { type: "set_thinking_level"; level: string }
  | { type: "cycle_thinking_level" }
  | { type: "compact" }
  | { type: "set_session_name"; name: string }
  | { type: "get_tree" }
  | { type: "bash"; command: string }
  | { type: "abort_bash" }
  | { type: "fork"; entryId: string }
  | { type: "switch_session"; sessionPath: string }

/** Dialog answers are fire-and-forget: pi owns the dialog's lifetime and
 *  timeouts, so there is no response to wait for. Exactly one of the three
 *  shapes — a value, a verdict, or a cancellation. */
export type PiNotification =
  | { type: "extension_ui_response"; id: string; value: unknown }
  | { type: "extension_ui_response"; id: string; confirmed: boolean }
  | { type: "extension_ui_response"; id: string; cancelled: true }

// ---------------------------------------------------------------------------
// What pi says back — read tolerantly.
// ---------------------------------------------------------------------------

export type PiResponse = {
  id: string
  command: string
  success: boolean
  /** pi's own sentence when success is false. */
  error?: string
  data?: unknown
}

/** Every non-response line pi prints: agent_start/settled, message deltas,
 *  tool executions, extension-UI requests — plus whatever pi adds next
 *  month. The known names are in the plan (§4); consumers narrow by
 *  `type` and must survive strangers. */
export type PiEvent = { type: string } & Record<string, unknown>

export type PiRpcExit = {
  code: number | null
  /** The last bytes of stderr — the honest note a dead child leaves. */
  stderrTail: string
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export type PiRpcSpawn = {
  executable: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
}

export type PiRpcClient = {
  request(
    command: PiCommand,
    options?: { timeoutMs?: number },
  ): Promise<PiResponse>
  notify(notification: PiNotification): void
  /** Fan-out of every event line. Answers a disposer. */
  events(listener: (event: PiEvent) => void): () => void
  /** Resolves exactly once, however the child ends. */
  readonly exited: Promise<PiRpcExit>
  kill(): void
  /** Joined resource cleanup, distinct from the immediate death notification. */
  readonly closed: Promise<void>
  close(): Promise<void>
}

/** A pi that cannot host a conversation — wrong version, dead at boot,
 *  corrupt stream. The message is the user-facing sentence. */
export class PiRpcRefusal extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Spawns the child and probes it before answering: every command in
 * `REQUIRED_PI_COMMANDS` must succeed, or the child is killed and the
 * refusal names what to do about it. A resolved promise is a usable pi.
 */
export type PiRpcProcess = Pick<Bun.Subprocess<"pipe", "pipe", "pipe">, "exited" | "kill"> & {
  /** The child's pid — its process group too, since the default spawn is
   *  detached. A foreign spawn without one is signalled alone, as before. */
  pid?: number
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  stdin: Pick<Bun.Subprocess<"pipe", "pipe", "pipe">["stdin"], "write" | "flush" | "end">
}

export const spawnPiRpc = async (
  spawn: PiRpcSpawn,
  options: {
    scope: DaemonScope
    probeTimeoutMs?: number
    /** The foreign process boundary; production always starts one Bun child. */
    spawn?: (input: PiRpcSpawn) => PiRpcProcess
    /** The close's wait for pi's exit before its requests drain without it. */
    drainBoundMs?: number
    /** Where a cleanup failure no caller waits on is spoken; the daemon's stderr. */
    report?: (message: string, error: unknown) => void
    /** The group's signals (the host's by default), the durable note a boot
     *  reaps the group by when this daemon died holding it, and the grace
     *  the group gets on the way out (CS-08). */
    processGroup?: { signals?: ProcessGroupSignals; ledger?: ProcessGroupLedger; budget?: ProcessGroupBudget }
  },
): Promise<PiRpcClient> => {
  const report = reporterOf(options.report)
  const groupSignals = options.processGroup?.signals ?? hostProcessGroupSignals
  const ledger = options.processGroup?.ledger
  const groupBudget = options.processGroup?.budget ?? { termGraceMs: KILL_ESCALATION_MS, killGraceMs: GROUP_KILL_GRACE_MS }
  const drainBoundMs = options.drainBoundMs ?? DRAIN_BOUND_MS
  const acquired = Promise.withResolvers<PiRpcProcess | undefined>()
  const death = Promise.withResolvers<PiRpcExit>()
  const closed = Promise.withResolvers<void>()
  void death.promise.catch(() => {})
  void closed.promise.catch(() => {})
  const killRequested = Promise.withResolvers<void>()
  const retireNow = Deferred.unsafeMake<void>(FiberId.none)
  const retired = Promise.withResolvers<"gone" | "survived" | "interrupted">()
  const stderrChunks: string[] = []
  let stderrBytes = 0
  let child: PiRpcProcess | undefined
  let stopping = false, exitSettled = false, killing = false
  let stdinEnd: Promise<void> | undefined
  const failures = new Map<"stdout" | "stderr" | "stdin", unknown>()
  const recordFailure = (name: "stdout" | "stderr" | "stdin", error: unknown) => {
    const previous = failures.get(name)
    if (previous !== error) failures.set(name, previous === undefined ? error : new AggregateError([previous, error], `Pi ${name} failed before cleanup completed.`))
  }
  const readers = new Map<"stdout" | "stderr", { cancel(): Promise<void> }>()
  const waiters = new Map<string, { command: string; resolve(response: PiResponse): void }>()
  const listeners = new Set<(event: PiEvent) => void>()
  let replay: PiEvent[] | null = []
  let requestCounter = 0

  /* pi and everything it started are one process group; the group is what
     gets signalled, and pi alone only when there is no group to speak of. */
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
    listeners.clear()
    replay = null
    for (const reader of readers.values()) void reader.cancel().catch(() => {})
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
    /* The requests drain once pi has exited — or once the bound passes, so a
       child that ignores its kill cannot hold every request's owner; the exit
       observer below keeps custody of the exit itself. */
    const owned = await acquired.promise
    if (!owned) return
    const outcome = await withDeadline<{ kind: "exited" } | { kind: "failed"; error: unknown } | "bound">(
      death.promise.then(() => ({ kind: "exited" as const }), (error: unknown) => ({ kind: "failed" as const, error })),
      { ms: drainBoundMs, expired: () => "bound" },
    )
    if (outcome === "bound") report("[tend] pi did not exit within the drain bound; draining its requests without it:", new ForeignWorkUnjoinedError(drainBoundMs))
    /* pi's exit is not the group's: a shell it backgrounded is still in the
       group. The group is retired whole before this close resolves, so a
       workspace removed after the close has nothing still running in it; a
       survivor is reported and its note kept for the next boot to reap. */
    if (owned.pid !== undefined) {
      Deferred.unsafeDone(retireNow, Exit.void)
      const fate = await retired.promise
      if (fate === "gone") { if (ledger) await ledger.forget().catch((error: unknown) => report("[tend] the process group note could not be removed; the next boot will find its group gone:", error)) }
      else if (fate === "survived") report(`[tend] pi's process group ${String(owned.pid)} survived SIGKILL; something it started is still running:`, new ForeignWorkUnjoinedError(groupBudget.termGraceMs + groupBudget.killGraceMs))
      else report(`[tend] pi's process group ${String(owned.pid)} was not retired; the daemon stopped before its grace ran out, and its note stands for the next boot:`, new Error("The process group retirement was interrupted."))
    }
    if (outcome !== "bound" && outcome.kind === "failed") throw outcome.error
  })
  const writes = scope.child()
  scope.own(async () => {
    await writes.close()
    await Promise.all([stdout, stderr])
    await stdinEnd
    if (failures.size) throw new AggregateError([...failures.values()], "Pi process IO did not close cleanly.")
  })
  scope.runFork(Effect.zipRight(Effect.promise(() => killRequested.promise),
    Effect.zipRight(Effect.sleep(KILL_ESCALATION_MS), Effect.sync(() => {
      if (!exitSettled && !signalGroup("SIGKILL")) { try { child?.kill(9) } catch { /* Custody still requires observed exit. */ } }
    }))))
  /* The group's retirement is a fiber this scope owns: forked now, while the
     scope accepts; woken by the drain once pi's exit has been waited on; and
     interruptible — a daemon stopping hard cuts its grace short and says so
     instead of sitting it out. Only the fiber's own answer forgets the note. */
  scope.runFork(Effect.zipRight(Deferred.await(retireNow), Effect.suspend(() =>
    child?.pid === undefined ? Effect.succeed("gone" as const)
      : retireProcessGroup(child.pid, groupSignals, groupBudget).pipe(Effect.catchAllDefect(error => {
        report("[tend] pi's process group could not be signalled:", error)
        return Effect.succeed("survived" as const)
      })))))
    .addObserver(exit => retired.resolve(Exit.isSuccess(exit) ? exit.value : "interrupted"))

  const settleExit = (code: number | null): void => {
    if (exitSettled) return
    exitSettled = true
    // Death must win a race against the fabricated failed request answers.
    death.resolve({ code, stderrTail: stderrChunks.join("").slice(-STDERR_TAIL_BYTES) })
    for (const [id, waiter] of waiters) waiter.resolve({ id, command: waiter.command, success: false,
      error: `pi exited (${String(code)}) before answering.` })
    waiters.clear()
  }
  const receive = (line: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      /* pi's side of the boundary: an unparseable line is skipped, not
         fatal — a partial write at exit must not take the transcript. */
      return
    }
    if (!isRecord(parsed) || typeof parsed.type !== "string") return
    if (parsed.type === "response" && typeof parsed.id === "string") {
      const waiter = waiters.get(parsed.id)
      if (waiter !== undefined) {
        waiter.resolve({
          id: parsed.id,
          command: typeof parsed.command === "string" ? parsed.command : "",
          success: parsed.success === true,
          ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
          ...(Object.hasOwn(parsed, "data") ? { data: parsed.data } : {}),
        })
        return
      }
      /* An uncorrelated response falls through as an event: pi answering
         someone else's id is a fact worth seeing, not a line to eat. */
    }
    const event = parsed as PiEvent
    if (listeners.size === 0) {
      if (replay !== null && replay.length < REPLAY_CAP) replay.push(event)
      return
    }
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch {
        /* A listener's bug is the listener's; it must not tear the stream
           for every other consumer — or strand the child unread. */
      }
    }
  }

  const pump = (name: "stdout" | "stderr", consume: (reader: ReadableStreamDefaultReader<Uint8Array>) => Promise<void>) => {
    const completed = Promise.withResolvers<void>()
    scope.runFork(Effect.promise(async () => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      let cancellation: Promise<void> | undefined
      const cancel = () => cancellation ??= Promise.resolve().then(() => reader?.cancel()).catch(error => { recordFailure(name, error) })
      try {
        const owned = await acquired.promise
        if (!owned) return
        reader = owned[name].getReader()
        readers.set(name, { cancel })
        if (stopping) void cancel()
        await consume(reader)
      } catch (error) {
        if (!stopping && !killing && !exitSettled) { recordFailure(name, error); kill() }
      } finally {
        await cancel()
        try { reader?.releaseLock() } catch (error) { recordFailure(name, error) }
        readers.delete(name)
        completed.resolve()
      }
    }).pipe(Effect.uninterruptible))
    return completed.promise
  }

  // LF alone delimits lines; a corrupt line stops parsing and retires its child.
  /* Each chunk is searched and measured once: the unfinished line's bytes
     are counted as they arrive, never re-measured whole, so a line near the
     bound costs its length rather than its length squared. */
  const stdout = pump("stdout", async reader => {
    const decoder = new TextDecoder()
    let buffered = "", bufferedBytes = 0, corrupt = false
    const corrupted = () => {
      corrupt = true
      stderrChunks.push("[tend] a stream line exceeded 32 MiB; killing pi")
      kill()
    }
    read: for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const text = decoder.decode(value, { stream: true })
      let start = 0
      let newline = text.indexOf("\n")
      while (newline !== -1) {
        let line = buffered + text.slice(start, newline)
        buffered = ""
        bufferedBytes = 0
        if (line.endsWith("\r")) line = line.slice(0, -1)
        if (Buffer.byteLength(line) > MAX_STREAM_LINE_BYTES) { corrupted(); break read }
        if (line !== "") receive(line)
        start = newline + 1
        newline = text.indexOf("\n", start)
      }
      const rest = start === 0 ? text : text.slice(start)
      buffered += rest
      bufferedBytes += Buffer.byteLength(rest)
      if (bufferedBytes > MAX_STREAM_LINE_BYTES) { corrupted(); break }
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
  scope.runFork(Effect.promise(async () => {
    const owned = await acquired.promise
    if (!owned) return
    try { settleExit(await owned.exited) }
    catch (error) {
      death.reject(error)
      for (const [id, waiter] of waiters) waiter.resolve({ id, command: waiter.command, success: false, error: "pi exit could not be observed." })
      waiters.clear()
      beginShutdown()
    }
    await Promise.all([stdout, stderr])
    // Do not join our own scope from one of its fibers; the memoized close
    // reports to `closed`, which the conversation host awaits.
    void scope.close().then(closed.resolve, closed.reject)
  }).pipe(Effect.uninterruptible))

  const write = (payload: Record<string, unknown>): void => {
    if (!scope.accepting || !child || exitSettled) return
    const flushed = Promise.withResolvers<void>()
    writes.runFork(Effect.promise(() => flushed.promise).pipe(Effect.uninterruptible))
    const failed = (error: unknown) => {
      if (!stopping || (error as NodeJS.ErrnoException)?.code !== "EPIPE") recordFailure("stdin", error)
      kill()
      flushed.resolve()
    }
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`)
      Promise.resolve(child.stdin.flush()).then(() => flushed.resolve(), failed)
    } catch (error) { failed(error) }
  }

  const request = (command: PiCommand, requestOptions?: { timeoutMs?: number }): Promise<PiResponse> => {
    const id = `tend-rpc-${(requestCounter += 1)}`
    if (exitSettled || !scope.accepting) return Promise.resolve({ id, command: command.type, success: false,
      error: exitSettled ? "pi has exited." : "pi is stopping." })
    const answer = Promise.withResolvers<PiResponse>()
    const requestScope = scope.child()
    const resolve = (response: PiResponse) => {
      if (!waiters.delete(id)) return
      answer.resolve(response)
      void requestScope.close().catch((error: unknown) => report(`[tend] the owner of pi request "${id}" did not close cleanly:`, error))
    }
    waiters.set(id, { command: command.type, resolve })
    const timeoutMs = requestOptions?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    requestScope.runFork(Effect.zipRight(Effect.sleep(timeoutMs), Effect.sync(() => resolve({ id, command: command.type, success: false,
      error: `pi did not answer "${command.type}" within ${String(Math.round(timeoutMs / 1000))} seconds.` }))))
    write({ ...command, id })
    return answer.promise
  }

  const client: PiRpcClient = {
    request,
    notify: notification => write({ ...notification }),
    events: listener => {
      if (!scope.accepting) return () => {}
      const buffered = replay
      replay = null
      listeners.add(listener)
      for (const event of buffered ?? []) { try { listener(event) } catch { /* Isolate each listener. */ } }
      return () => { listeners.delete(listener) }
    },
    exited: death.promise,
    closed: closed.promise,
    kill,
    close: () => scope.close(),
  }
  try {
    /* Detached: pi leads a process group of its own (the daemon has no
       controlling terminal for it to lose), so its whole tree is one unit. */
    child = (options.spawn ?? (input => Bun.spawn([input.executable, ...input.args], {
      cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true,
    })))(spawn)
    acquired.resolve(child)
    if (ledger && child.pid !== undefined) {
      await ledger.record(child.pid).catch((error: unknown) =>
        report("[tend] the process group note could not be written; a daemon crash would leave this conversation's processes unreaped:", error))
    }
    if (!scope.accepting) beginShutdown()
  } catch (error) {
    acquired.resolve(undefined)
    await scope.close()
    throw new PiRpcRefusal(`The agent program could not start: ${error instanceof Error ? error.message : String(error)}.`)
  }

  try {
    for (const probe of REQUIRED_PI_COMMANDS) {
      const answer = await Promise.race([
        request({ type: probe }, { timeoutMs: options.probeTimeoutMs ?? CONVERSATION_PROBE_TIMEOUT_MS }), death.promise,
      ])
      if ("stderrTail" in answer || exitSettled) {
        const exit = "stderrTail" in answer ? answer : await death.promise
        throw new PiRpcRefusal(`The agent program exited (${String(exit.code)}) before it could be probed.` +
          (exit.stderrTail === "" ? "" : ` It said: ${exit.stderrTail.slice(-300)}`))
      }
      if (!answer.success) throw new PiRpcRefusal(
        `This pi does not speak the RPC surface Tend requires ("${probe}" failed: ${answer.error ?? "no answer"}). ` +
        "Upgrade to @earendil-works/pi-coding-agent 0.84 or newer.")
    }
    return client
  } catch (error) {
    try { await client.close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Pi startup and cleanup failed.") }
    throw error
  }
}
