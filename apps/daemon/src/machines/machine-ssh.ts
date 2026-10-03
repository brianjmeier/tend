/** SSH machine transport (§10).
 *
 * The public station surface carries an alias. This module asks OpenSSH for
 * the effective configuration and reduces it to the only identity Tend owns:
 * canonical `user@hostname`. No SSH configuration parser is duplicated here.
 */

import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as ExecutionStrategy from "effect/ExecutionStrategy"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Runtime from "effect/Runtime"
import * as Scope from "effect/Scope"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { stopByLadder, TERM_THEN_KILL } from "../runtime/disposable-subprocess"
import { lstat, mkdir, unlink } from "node:fs/promises"
import { createConnection } from "node:net"

import { sshHostResolutionMessage } from "../runtime/product-copy"
import { MachineUnavailable } from "./machine-failures"
import { foreignPromise } from "../runtime/foreign-work"
import { report } from "../runtime/report"
import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"
import {
  DEFAULT_HEARTBEAT_POLICY,
  type ConnectionFailureReason,
  type HeartbeatPolicy,
} from "../../../../packages/protocol/src/connection-state"

export type SshCommandResult = {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export type SshCommandRunner = {
  run(
    argv: readonly string[],
    options?: {
      readonly stdin?: Uint8Array | string
      readonly signal?: AbortSignal
    },
  ): Promise<SshCommandResult>
}

export type SshProcess = {
  /** Settles only after the underlying operating-system process has exited. */
  readonly exited: Promise<number>
  /** Present only for the SSH master diagnostic pipe; callers must classify
   *  it locally and must never retain or report its contents. */
  readonly stderr?: ReadableStream<Uint8Array>
  /** Present only on a process spawned with held-open stdin. */
  readonly releaseStdin?: () => void
  kill(signal?: "SIGTERM" | "SIGKILL"): void
}

export type SshCustodyProcess = SshProcess & {
  /** Deliver EOF without signaling the process. This is the normal ownership
   * release; forceful retirement is a separate operation. */
  releaseStdin(): void
}

export type SshProcessRunner = SshCommandRunner & {
  spawn(
    argv: readonly string[],
    options?: { readonly holdStdinOpen?: true; readonly captureStderr?: true },
  ): SshProcess
}

const SSH_MASTER_DIAGNOSTIC_LIMIT_BYTES = 16 * 1024
const IAP_INTERACTIVE_REAUTHENTICATION = /^ERROR: \(gcloud\.compute\.start-iap-tunnel\) There was a problem refreshing your current auth tokens: Reauthentication failed\. cannot prompt during non-interactive execution\.$/m

const PROXY_TIMED_OUT_BEFORE_BANNER = /^(?:Connection timed out during banner exchange|kex_exchange_identification: )/m

/** Recognize only the observed failures: the non-interactive gcloud IAP
 *  reauthentication, and a proxy that never reached the server's banner.
 *  The raw diagnostic remains ephemeral and is never surfaced. */
export const classifySshMasterFailure = (
  stderr: string,
): ConnectionFailureReason | undefined => {
  if (IAP_INTERACTIVE_REAUTHENTICATION.test(stderr)) return "auth-required"
  if (PROXY_TIMED_OUT_BEFORE_BANNER.test(stderr)) return "slow-proxy"
  return undefined
}

const readSshMasterFailure = async (
  stderr: ReadableStream<Uint8Array> | undefined,
  masterExited: Promise<unknown>,
  timers: Timers,
): Promise<ConnectionFailureReason | undefined> => {
  if (stderr === undefined) return undefined
  const reader = stderr.getReader()
  const chunks: Uint8Array[] = []
  let retained = 0
  let exitTimer: unknown
  try {
    let nextRead = reader.read()
    let exitObserved = false
    const exit = masterExited.then(() => { exitObserved = true }, () => { exitObserved = true })
    let exitDrain: Promise<{ readonly kind: "timeout" }> | undefined
    for (;;) {
      const outcome = exitObserved
        ? await Promise.race([
            nextRead.then(value => ({ kind: "read" as const, value })),
            exitDrain ??= new Promise(resolve => {
              exitTimer = timers.setTimeout(() => resolve({ kind: "timeout" }), 50)
            }),
          ])
        : await Promise.race([
            nextRead.then(value => ({ kind: "read" as const, value })),
            exit.then(() => ({ kind: "exited" as const })),
      ])
      if (outcome.kind === "timeout") {
        await Promise.race([reader.cancel().catch(() => undefined), Bun.sleep(0)])
        await nextRead.catch(() => ({ done: true, value: undefined }))
        break
      }
      if (outcome.kind === "exited") continue
      const { value, done } = outcome.value
      if (done) break
      nextRead = reader.read()
      const remaining = SSH_MASTER_DIAGNOSTIC_LIMIT_BYTES - retained
      if (remaining <= 0) continue
      const piece = value.subarray(0, remaining)
      chunks.push(piece.slice())
      retained += piece.byteLength
    }
  } finally {
    if (exitTimer !== undefined) timers.clearTimeout(exitTimer)
    reader.releaseLock()
  }
  const bytes = new Uint8Array(retained)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return classifySshMasterFailure(new TextDecoder().decode(bytes))
}

/** Build one idempotent custody boundary for SSH children. Retirement is not
 * complete until the process reports exit; surviving the final KILL window is
 * a bounded failure, never false success. */
export const createSshProcessRetirer = (
  sleep: (milliseconds: number) => Promise<void> = Bun.sleep,
): ((process: SshProcess) => Promise<void>) => {
  const retirements = new WeakMap<SshProcess, Promise<void>>()
  return (process) => {
    const existing = retirements.get(process)
    if (existing !== undefined) return existing
    const retirement = (async () => {
      let didExit = false
      let exitObservationFailed = false
      let exitObservationFailure: unknown
      const joined = process.exited.then(
        () => {
          didExit = true
        },
        (error) => {
          exitObservationFailed = true
          exitObservationFailure = error
        },
      )
      await Promise.resolve()
      if (didExit) {
        await joined
        return
      }
      try {
        process.releaseStdin?.()
      } catch {
        /* EOF is the graceful path. A broken release callback must not leave
           the owned process alive; TERM/KILL below remain authoritative. */
      }
      if (await stopByLadder((signal) => process.kill(signal), process.exited, { ladder: TERM_THEN_KILL, sleep })) { await joined; return }
      if (exitObservationFailed) {
        throw new AggregateError(
          [exitObservationFailure],
          "An SSH process could not be stopped.",
        )
      }
      throw new Error("An SSH process could not be stopped.")
    })()
    retirements.set(process, retirement)
    return retirement
  }
}

const readBoundedOutput = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maximumBytes: number,
): Promise<string> => {
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maximumBytes) {
        await reader.cancel()
        throw new Error("The SSH command produced too much output.")
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

/** Production boundary kept behind the narrow runner used by every identity,
 * master, provisioning and retirement test. Bytes are stdin, never argv; the
 * bounded output prevents a hostile remote from growing the daemon without
 * limit. */
type SshCommandProcess = SshProcess & {
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
}

export const createBunSshProcessRunner = (options?: {
  readonly maximumOutputBytes?: number
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly spawnCommand?: (
    argv: readonly string[],
    stdin: Uint8Array | string | undefined,
  ) => SshCommandProcess
}): SshProcessRunner => {
  const maximumOutputBytes = options?.maximumOutputBytes ?? 2 * 1024 * 1024
  const retire = createSshProcessRetirer(options?.sleep)
  const spawnCommand =
    options?.spawnCommand ??
    ((argv: readonly string[], stdin: Uint8Array | string | undefined) =>
      Bun.spawn([...argv], {
        stdin:
          stdin === undefined
            ? "ignore"
            : typeof stdin === "string"
              ? new Blob([stdin])
              : stdin,
        stdout: "pipe",
        stderr: "pipe",
      }))
  return {
    run: async (argv, runOptions) => {
      if (runOptions?.signal?.aborted) {
        throw new Error("The SSH command was aborted.")
      }
      const process = spawnCommand(argv, runOptions?.stdin)
      const readers = [process.stdout.getReader(), process.stderr.getReader()]
      const output = readers.map(reader => readBoundedOutput(reader, maximumOutputBytes))
      let rejectAbort: ((error: Error) => void) | undefined
      const aborted = new Promise<never>((_resolve, reject) => {
        rejectAbort = reject
      })
      const abort = () =>
        rejectAbort?.(new Error("The SSH command was aborted."))
      runOptions?.signal?.addEventListener("abort", abort, { once: true })
      if (runOptions?.signal?.aborted) abort()
      try {
        const execution = Promise.all([
          output[0]!,
          output[1]!,
          process.exited,
        ])
        const [stdout, stderr, exitCode] = await (runOptions?.signal ===
        undefined
          ? execution
          : Promise.race([execution, aborted]))
        return { exitCode, stdout, stderr }
      } catch (error) {
        const retirement = retire(process)
        // Cancel sibling reads as well as the failing stream, and join their
        // cancellation callbacks before giving up custody of this command.
        await Promise.allSettled([
          retirement,
          ...readers.map(reader => reader.cancel()),
          ...output,
        ])
        await retirement
        throw error
      } finally {
        runOptions?.signal?.removeEventListener("abort", abort)
      }
    },
    spawn: (argv, spawnOptions) => {
      const holdStdinOpen = spawnOptions?.holdStdinOpen === true
      const captureStderr = spawnOptions?.captureStderr === true
      const child = Bun.spawn([...argv], {
        stdin: holdStdinOpen ? "pipe" : "ignore",
        stdout: "ignore",
        stderr: captureStderr ? "pipe" : "ignore",
      })
      let custodyInput = holdStdinOpen ? child.stdin : undefined
      const releaseCustodyInput = (): void => {
        const input = custodyInput
        custodyInput = undefined
        try {
          input?.end()
        } catch {
          /* Process exit still closes the descriptor and remains authoritative. */
        }
      }
      return {
        exited: child.exited.finally(releaseCustodyInput),
        ...(captureStderr && child.stderr != null ? { stderr: child.stderr } : {}),
        releaseStdin: releaseCustodyInput,
        kill: (signal = "SIGTERM") => {
          try {
            globalThis.process.kill(child.pid, signal)
          } catch (error) {
            if (
              typeof error !== "object" ||
              error === null ||
              !("code" in error) ||
              error.code !== "ESRCH"
            ) {
              throw error
            }
          }
        },
      }
    },
  }
}

export type SshConnection = {
  readonly id: string
  readonly host: string
  readonly controlPath: string
  ensureMaster(): Promise<void>
  /** Present on the owned pool connection. Optional so bounded provisioner
   *  adapters need not pretend to own a ControlMaster generation. */
  readonly transportRecovery?: {
    snapshot(): number
    /** Retire a master whose forwarded data path failed even if OpenSSH has
     *  not exited yet. A stale failure cannot retire its healthy successor. */
    invalidate(generation: number): Promise<void>
  }
  runRemote(
    argv: readonly string[],
    options?: {
      readonly stdin?: Uint8Array | string
      readonly signal?: AbortSignal
      /** Raises the command deadline for heavy payloads and remote hashes;
       * the default stays the control-command budget. */
      readonly timeoutMs?: number
    },
  ): Promise<SshCommandResult>
  /** A dedicated non-multiplexed channel whose held-open stdin is an EOF
   *  tether to local custody. Callers explicitly release the remote owner;
   *  exact remote retirement remains the partition fallback. */
  spawnRemote(argv: readonly string[]): Promise<SshCustodyProcess>
  forward(localSocketPath: string, remoteSocketPath: string): Promise<void>
  readonly bulk?: SshBulkLane
  wrapAttach(
    command: import("../../../../packages/tend/src/index").AttachCommand,
  ): import("../../../../packages/tend/src/index").AttachCommand
}

export type SshBulkLane = {
  readonly socketPath: string
  /** Holds the lane open until the returned release; the lane closes its
   *  master once nothing has held it for BULK_IDLE_CLOSE_MS. */
  open(): Promise<() => void>
  readonly transportRecovery: {
    snapshot(): number
    invalidate(generation: number): Promise<void>
  }
}

export type SshConnectionPool = {
  connection(host: string): Promise<SshConnection>
  stop(): Promise<void>
}

const resolutionError = (): Error => new Error(sshHostResolutionMessage)

const validAlias = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,254}$/
const validUser = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/
const validHostname = /^[A-Za-z0-9][A-Za-z0-9.:%_-]{0,254}$/
const validSetting = /^[a-z][a-z0-9-]*$/i
/** How long a dial may take before it is a failure: both ssh's own
 *  ConnectTimeout and the pool's wait for a master to come up. One number,
 *  because a ConnectTimeout shorter than the wait killed every master
 *  behind a gcloud IAP ProxyCommand that a loaded Mac slowed past ten
 *  seconds (2026-10-01). */
const SSH_CONNECT_BUDGET_MS = 30_000
const MASTER_READINESS_WAIT_BUDGET_MS = SSH_CONNECT_BUDGET_MS
/** How long the pool waits between redials of a master that will not come
 *  up: 100 ms doubling, held at thirty seconds, never giving up — a Wi-Fi
 *  roam, a VPN redial, or an IAP tunnel rebuild all outlast a short
 *  ladder, and the socket comes back when the network does. */
const MASTER_REDIAL_CAP_MS = 30_000
export const BULK_IDLE_CLOSE_MS = 3 * 60_000
/** Every SSH Tend spawns carries its own liveness — the same posture as an
 *  autossh session: a probe every `intervalMs` (five seconds by default),
 *  dead only at `missesBeforeDead` misses (four — several, never one), and
 *  a dial into a black hole is refused at the connect budget rather than riding
 *  the command timeout. The numbers are the shared heartbeat policy
 *  (`connection-state.ts`), configurable through the shell's settings. A
 *  user's ssh_config may say more; Tend never depends on it saying this. */
export const sshLivenessOptions = (policy: HeartbeatPolicy): readonly string[] => [
  "-o",
  `ServerAliveInterval=${Math.max(1, Math.round(policy.intervalMs / 1_000))}`,
  "-o",
  `ServerAliveCountMax=${policy.missesBeforeDead}`,
  "-o",
  `ConnectTimeout=${SSH_CONNECT_BUDGET_MS / 1_000}`,
]
/** The default policy's options, for the probe that proves ssh takes them. */
export const SSH_LIVENESS_OPTIONS: readonly string[] = sshLivenessOptions(DEFAULT_HEARTBEAT_POLICY)
/** macOS stores 104 bytes in `sockaddr_un.sun_path`. OpenSSH appends a
 * 17-byte temporary suffix while binding, and the path needs a trailing NUL. */
const CONTROL_PATH_MAXIMUM_BYTES = 104 - 17 - 1

/** Resolve one author-written alias through OpenSSH itself. Output is parsed
 * fail-closed: exactly one `user` and `hostname`, no malformed lines or
 * control bytes, and bounded values suitable for identity/path derivation. */
export const resolveSshIdentity = async (
  host: string,
  runner: SshCommandRunner,
  signal?: AbortSignal,
): Promise<string> => {
  if (!validAlias.test(host)) throw resolutionError()
  const result = await runner.run(
    ["ssh", "-G", "--", host],
    signal === undefined ? undefined : { signal },
  )
  if (
    result.exitCode !== 0 ||
    result.stdout.length === 0 ||
    result.stdout.length > 1024 * 1024 ||
    /[\u0000\r\u007f\u0085\u2028\u2029]/.test(result.stdout)
  ) {
    throw resolutionError()
  }

  let user: string | undefined
  let hostname: string | undefined
  for (const line of result.stdout.split("\n")) {
    if (line.length === 0) continue
    if (line.length > 8_192) throw resolutionError()
    const match = /^([^\t ]+)[\t ]+(.+)$/.exec(line)
    if (match === null || !validSetting.test(match[1]!)) {
      throw resolutionError()
    }
    const key = match[1]!.toLowerCase()
    const value = match[2]!
    if (key === "user") {
      if (user !== undefined || !validUser.test(value)) throw resolutionError()
      user = value
    }
    if (key === "hostname") {
      if (hostname !== undefined || !validHostname.test(value)) {
        throw resolutionError()
      }
      hostname = value.toLowerCase()
    }
  }
  if (user === undefined || hostname === undefined) throw resolutionError()
  return `${user}@${hostname}`
}

const machineUnavailable = (id: string): Error =>
  new MachineUnavailable({ machineId: id })

const abortable = <Result>(
  promise: Promise<Result>,
  signal: AbortSignal,
  abortError: () => Error,
): Promise<Result> =>
  new Promise((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted)
      reject(abortError())
    }
    if (signal.aborted) {
      aborted()
      return
    }
    signal.addEventListener("abort", aborted, { once: true })
    void promise.then(
      (value) => {
        signal.removeEventListener("abort", aborted)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener("abort", aborted)
        reject(error)
      },
    )
  })

const shellWord = (value: string): string =>
  `'${value.replaceAll("'", `'"'"'`)}'`

const remoteCommand = (argv: readonly string[]): string => {
  if (
    argv.length === 0 ||
    argv.some(
      (word) =>
        typeof word !== "string" || word.length === 0 || word.includes("\0"),
    )
  ) {
    throw new Error("The remote command was refused.")
  }
  return argv.map(shellWord).join(" ")
}

export const remoteUserCommand = (
  argv: readonly string[],
): readonly string[] => [
  "/bin/sh",
  "-lc",
  'exec "$@"',
  "tend-user-command",
  ...argv,
]

/** One process-owning connection object per canonical identity. Aliases are
 * resolved before this map is consulted, so stations spelling the same host
 * differently converge on one ControlMaster and one later daemon tunnel. */
export const createSshConnectionPool = (options: {
  scope: DaemonScope
  /** Keep existing transport usable until dependent owners release it. */
  beforeStop?: () => Promise<void>
  runner: SshProcessRunner
  /** The clock every command deadline and the master's exit drain arm on. */
  timers: Timers
  uid?: number
  runtimeDirectory?: string
  sleep?: (milliseconds: number) => Promise<void>
  remoteCommandTimeoutMs?: number
  onState?: (id: string, state: "ready" | "reconnecting") => void
  /** The heartbeat every master and command carries; the default when absent. */
  heartbeat?: HeartbeatPolicy
  /** The bulk lane's idle clock; the fiber's own unless a test hands in its own. */
  idleWait?: (milliseconds: number, signal: AbortSignal) => Promise<void>
}): SshConnectionPool => {
  const livenessOptions = sshLivenessOptions(options.heartbeat ?? DEFAULT_HEARTBEAT_POLICY)
  const uid = options.uid ?? process.getuid?.() ?? 0
  const runtimeDirectory = options.runtimeDirectory ?? `/tmp/tend-ssh-${uid}`
  const sleep = options.sleep ?? Bun.sleep
  const remoteCommandTimeoutMs = options.remoteCommandTimeoutMs ?? 60_000
  const connections = new Map<
    string,
    SshConnection & { close(): Promise<void> }
  >()
  /* Aliases are static configuration: one `ssh -G` resolution per alias is
     enough for the pool's lifetime. A failed resolution is not cached —
     the next caller retries. */
  const identityCache = new Map<string, Promise<string>>()
  const transportAbort = new AbortController()
  let sync!: <A, E>(effect: Effect.Effect<A, E>) => A
  let execute!: <A, E>(effect: Effect.Effect<A, E>) => Promise<A>
  let newOwner!: () => Scope.CloseableScope
  let identityOwner!: Scope.CloseableScope
  const launch = (owner: Scope.Scope, work: Effect.Effect<void>) =>
    sync(Effect.forkIn(work, owner))
  const closeOwner = (owner: Scope.CloseableScope) => execute(Scope.close(owner, Exit.void))
  const ownTask = <A>(owner: Scope.Scope, start: () => Promise<A>): Promise<A> => {
    const answer = Promise.withResolvers<A>()
    void answer.promise.catch(() => undefined)
    launch(owner, Effect.promise(async () => {
      try { answer.resolve(await start()) }
      catch (error) { answer.reject(error) }
    }).pipe(Effect.uninterruptible))
    return answer.promise
  }
  // Commands keep their actual runner Promise after deadline/caller refusal.
  // Their fiber is registered before foreign code can synchronously stop the pool.
  const runTracked = <A>(
    owner: Scope.Scope,
    deadlineMs: number,
    start: (signal: AbortSignal) => Promise<A>,
    abortError: () => Error,
    parentSignal?: AbortSignal,
  ) => {
    const abort = new AbortController()
    const signal = parentSignal === undefined ? abort.signal : AbortSignal.any([parentSignal, abort.signal])
    const answer = Promise.withResolvers<A>()
    const drained = Promise.withResolvers<void>()
    void answer.promise.catch(() => undefined)
    launch(owner, Effect.promise(async () => {
      const timeout = options.timers.setTimeout(() => abort.abort(), deadlineMs)
      try { answer.resolve(await start(signal)) }
      catch (error) { answer.reject(error) }
      finally { options.timers.clearTimeout(timeout); drained.resolve() }
    }).pipe(Effect.uninterruptible))
    return { result: abortable(answer.promise, signal, abortError), drain: drained.promise }
  }
  const retireProcess = createSshProcessRetirer(sleep)
  let stopRequested = false
  let closed = false
  let stopping: Promise<void> | undefined

  const resolveIdentity = (host: string): Promise<string> => {
    if (stopRequested) return Promise.reject(resolutionError())
    const cached = identityCache.get(host)
    if (cached !== undefined) return cached
    const { result: resolution } = runTracked(
      identityOwner, remoteCommandTimeoutMs,
      signal => resolveSshIdentity(host, options.runner, signal),
      resolutionError, transportAbort.signal,
    )
    resolution.catch(() => {
      identityCache.delete(host)
    })
    identityCache.set(host, resolution)
    return resolution
  }

  const makeLane = (
    id: string,
    host: string,
    controlPath: string,
    onState: ((id: string, state: "ready" | "reconnecting") => void) | undefined,
  ) => {
    let child: SshProcess | undefined
    let masterGeneration = 0
    let ready = false
    let masterExitObservationFailed = false
    let start: Promise<void> | undefined
    let reconnect: Promise<void> | undefined
    let masterRetirement: Promise<void> | undefined
    let forwardMapping:
      { readonly local: string; readonly remote: string } | undefined
    let forwardReady = false
    let forwarding: Promise<void> | undefined
    let forwardCustody:
      | {
          readonly path: string
          readonly device: number
          readonly inode: number
        }
      | undefined
    const owner = newOwner()
    // Graceful mux exit must remain usable while the normal owner is draining.
    const cleanupCommands = newOwner()
    let closing: Promise<void> | undefined
    let isParked = false
    let remoteProcessExitObservationFailed = false
    const processStops = new WeakMap<SshProcess, () => Promise<void>>()
    const retirementFailures: Array<{ master: boolean; order: number; error: unknown }> = []
    let processOrder = 0

    const ownProcess = async (master: boolean, spawn: () => SshProcess): Promise<SshProcess> => {
      const acquired = Promise.withResolvers<SshProcess>()
      const finished = Promise.withResolvers<void>()
      const order = processOrder++
      let process: SshProcess | undefined
      let failure: { error: unknown } | undefined
      let stopping: Promise<void> | undefined
      let fiber!: Fiber.RuntimeFiber<void, never>
      const stop = () => stopping ??= execute(Fiber.interrupt(fiber)).then(() => finished.promise).then(() => {
        if (failure !== undefined) throw failure.error
      })
      fiber = launch(owner, Effect.gen(function*() {
        const held = yield* Effect.acquireRelease(Effect.sync(() => {
          process = spawn()
          processStops.set(process, stop)
          acquired.resolve(process)
          return process
        }), held => Effect.promise(async () => {
          try {
            if (master && closed) {
              await runSshCommand(["ssh", "-S", controlPath, "-O", "exit", "--", host], undefined, true)
                .catch(() => undefined)
            }
            await retireProcess(held)
          } catch (error) {
            failure = { error }
            retirementFailures.push({ master, order, error })
            if (master) masterExitObservationFailed = true
            else remoteProcessExitObservationFailed = true
          }
        }))
        yield* Effect.async<void>(resume => {
          void held.exited.then(() => resume(Effect.void), () => {
            // A failed exit observation is still a live custody obligation.
            if (master) masterExitObservationFailed = true
            else remoteProcessExitObservationFailed = true
          })
        })
      }).pipe(Effect.scoped, Effect.onExit(exit => Effect.sync(() => {
        if (process === undefined && Exit.isFailure(exit)) acquired.reject(Cause.squash(exit.cause))
        finished.resolve()
      })), Effect.interruptible))
      const held = await acquired.promise
      if (closed) {
        await stop()
        throw machineUnavailable(id)
      }
      return held
    }
    const retireOwnedProcess = (process: SshProcess): Promise<void> => processStops.get(process)!()

    const pause = (milliseconds: number): Promise<void> => {
      const answer = Promise.withResolvers<void>()
      const wait = options.sleep === undefined ? Effect.sleep(milliseconds) : Effect.async<void, unknown>(resume => {
        const running = options.sleep!(milliseconds)
        void running.then(() => resume(Effect.void), error => resume(Effect.fail(error)))
        return Effect.promise(async () => { await running })
      })
      launch(owner, wait.pipe(Effect.onExit(exit => Effect.sync(() => {
        if (Exit.isFailure(exit) && !Cause.isInterruptedOnly(exit.cause)) answer.reject(Cause.squash(exit.cause))
        else answer.resolve()
      })), Effect.catchAllCause(() => Effect.void), Effect.interruptible))
      return answer.promise
    }

    /** Every short SSH control or remote command crosses one custody seam:
     * admission check, deadline, abort signal, and shutdown registry. A
     * caller carrying a heavy payload or a remote hash may raise the
     * deadline; the default stays the control-command budget. */
    const runSshCommand = async (
      argv: readonly string[],
      runOptions?: {
        readonly stdin?: Uint8Array | string
        readonly signal?: AbortSignal
        readonly timeoutMs?: number
      },
      allowDuringShutdown = false,
    ): Promise<SshCommandResult> => {
      if (
        (closed ||
          masterExitObservationFailed ||
          remoteProcessExitObservationFailed) &&
        !allowDuringShutdown
      ) {
        throw machineUnavailable(id)
      }
      const callerSignal = runOptions?.signal
      const parentSignal = allowDuringShutdown ? callerSignal : callerSignal === undefined
        ? transportAbort.signal : AbortSignal.any([transportAbort.signal, callerSignal])
      const { result, drain } = runTracked(
        allowDuringShutdown ? cleanupCommands : owner,
        runOptions?.timeoutMs ?? remoteCommandTimeoutMs,
        signal => options.runner.run(argv, { stdin: runOptions?.stdin, signal }),
        () => machineUnavailable(id), parentSignal,
      )
      try {
        const answer = await result
        if (callerSignal?.aborted) throw machineUnavailable(id)
        return answer
      } catch (error) {
        if (callerSignal?.aborted) {
          await drain
          throw machineUnavailable(id)
        }
        throw error
      }
    }

    const preparePaths = async (): Promise<void> => {
      if (
        !runtimeDirectory.startsWith("/") ||
        runtimeDirectory.includes("\0") ||
        new TextEncoder().encode(controlPath).byteLength >
          CONTROL_PATH_MAXIMUM_BYTES
      ) {
        throw machineUnavailable(id)
      }
      try {
        await mkdir(runtimeDirectory, { mode: 0o700 })
      } catch (error) {
        if (
          typeof error !== "object" ||
          error === null ||
          Reflect.get(error, "code") !== "EEXIST"
        ) {
          throw machineUnavailable(id)
        }
      }
      const stat = await lstat(runtimeDirectory).catch(() => undefined)
      if (
        stat === undefined ||
        stat.isSymbolicLink() ||
        !stat.isDirectory() ||
        stat.uid !== uid ||
        (stat.mode & 0o077) !== 0
      ) {
        throw machineUnavailable(id)
      }
    }

    const inspectForwardPath = async (path: string) => {
      try {
        return await lstat(path)
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          Reflect.get(error, "code") === "ENOENT"
        ) {
          return undefined
        }
        throw machineUnavailable(id)
      }
    }

    const sameSocket = (
      path: string,
      socket: Awaited<ReturnType<typeof lstat>>,
      expected?: typeof forwardCustody,
    ): boolean =>
      !socket.isSymbolicLink() &&
      socket.isSocket() &&
      socket.uid === uid &&
      (expected === undefined ||
        (expected.path === path &&
          expected.device === socket.dev &&
          expected.inode === socket.ino))

    const probeForwardSocket = (
      path: string,
    ): Promise<"live" | "stale"> =>
      new Promise((resolve, reject) => {
        const socket = createConnection({ path })
        socket.once("connect", () => {
          socket.destroy()
          resolve("live")
        })
        socket.once("error", (error) => {
          socket.destroy()
          // macOS can report either code for an orphaned Unix socket path.
          // A second lstat below distinguishes an orphan from raced absence.
          const code = Reflect.get(error, "code")
          if (code === "ENOENT" || code === "ECONNREFUSED") {
            resolve("stale")
            return
          }
          reject(machineUnavailable(id))
        })
      })

    const prepareSocketPath = async (path: string): Promise<void> => {
      await preparePaths()
      const observed = await inspectForwardPath(path)
      if (observed === undefined) {
        return
      }
      if (!sameSocket(path, observed)) throw machineUnavailable(id)

      const state = await probeForwardSocket(path)
      if (state === "live") throw machineUnavailable(id)

      const confirmed = await inspectForwardPath(path)
      if (confirmed === undefined) {
        return
      }
      if (
        !sameSocket(path, confirmed) ||
        confirmed.dev !== observed.dev ||
        confirmed.ino !== observed.ino
      ) {
        throw machineUnavailable(id)
      }
      try {
        await unlink(path)
      } catch {
        throw machineUnavailable(id)
      }
      if ((await inspectForwardPath(path)) !== undefined) {
        throw machineUnavailable(id)
      }
    }

    /** OpenSSH's success status is not proof that a StreamLocal endpoint was
     * installed. The connection owner establishes absence, runs the mux
     * operation, and adopts only the fresh socket it can verify itself. */
    const installForward = async (
      signal?: AbortSignal,
    ): Promise<typeof forwardMapping> => {
      const mapping = forwardMapping
      if (mapping === undefined) return undefined
      await prepareSocketPath(mapping.local)
      forwardCustody = undefined
      const result = await runSshCommand(
        [
          "ssh",
          "-S",
          controlPath,
          "-O",
          "forward",
          "-L",
          `${mapping.local}:${mapping.remote}`,
          "--",
          host,
        ],
        signal === undefined ? undefined : { signal },
      )
      if (result.exitCode !== 0) throw machineUnavailable(id)
      const installed = await inspectForwardPath(mapping.local)
      if (installed === undefined || !sameSocket(mapping.local, installed)) {
        throw machineUnavailable(id)
      }
      forwardCustody = {
        path: mapping.local,
        device: installed.dev,
        inode: installed.ino,
      }
      return mapping
    }

    const cleanForwardPath = async (): Promise<void> => {
      const custody = forwardCustody
      if (custody === undefined) return
      try {
        const observed = await inspectForwardPath(custody.path)
        if (
          observed === undefined ||
          !sameSocket(custody.path, observed, custody)
        ) {
          return
        }
        await unlink(custody.path)
      } catch {
        /* Cleanup is best-effort; a changed occupant is outside our custody. */
      }
    }

    const ownedForwardIsLive = async (): Promise<boolean> => {
      const mapping = forwardMapping
      const custody = forwardCustody
      if (mapping === undefined || custody === undefined) return false
      const observed = await inspectForwardPath(mapping.local)
      if (
        observed === undefined ||
        !sameSocket(mapping.local, observed, custody) ||
        (await probeForwardSocket(mapping.local)) !== "live"
      ) {
        return false
      }
      const confirmed = await inspectForwardPath(mapping.local)
      return (
        confirmed !== undefined &&
        sameSocket(mapping.local, confirmed, custody)
      )
    }

    const scheduleReconnect = (): void => {
      if (closed || reconnect !== undefined) return
      reconnect = ownTask(owner, async () => {
        /* Never bounded: the ladder climbs to its cap and stays there until
           the master comes up or the pool closes. A foreground caller may
           also enter through the same `start` promise. */
        for (let attempt = 0; !closed; attempt += 1) {
          await pause(cappedExponentialDelay(attempt, 100, 2, MASTER_REDIAL_CAP_MS))
          if (closed || ready || isParked) return
          try {
            start ??= begin().catch((error) => {
              start = undefined
              throw error
            })
            await start
            return
          } catch {
            /* The next rung. */
          }
        }
      }).finally(() => {
        reconnect = undefined
      })
      void reconnect.catch(() => undefined)
    }

    const invalidateMaster = (generation: number, isRedialing = true): Promise<void> => {
      if (closed) return Promise.reject(machineUnavailable(id))
      if (generation !== masterGeneration) return Promise.resolve()
      if (masterRetirement !== undefined) return masterRetirement
      /* Readers may still report the retired generation while its successor
         is starting. Until a master is published ready, no data-path report
         is evidence against the child currently under construction. */
      if (!ready) return Promise.resolve()
      ready = false
      forwardReady = false
      forwarding = undefined
      start = undefined
      const stale = child
      child = undefined
      if (isRedialing) onState?.(id, "reconnecting")
      const retirement = ownTask(owner, async () => {
        if (stale !== undefined) {
          try {
            await retireOwnedProcess(stale)
          } catch (error) {
            masterExitObservationFailed = true
            throw error
          }
        }
        if (!closed && isRedialing) scheduleReconnect()
      })
      masterRetirement = retirement
      const clear = () => {
        if (masterRetirement === retirement) masterRetirement = undefined
      }
      /* A failed retirement means the old process may still be alive. Keep
         that failed boundary latched: clearing it would let a duplicate
         failure schedule a second master without proving exclusive custody. */
      void retirement.then(clear, () => undefined)
      return retirement
    }

    const begin = (): Promise<void> => ownTask(owner, async () => {
      if (closed) throw machineUnavailable(id)
      // OpenSSH disables multiplexing when a dead control socket survives its
      // previous owner. Retire only a proven orphan before starting our master.
      await prepareSocketPath(controlPath)
      if (closed) throw machineUnavailable(id)
      onState?.(id, "reconnecting")
      const spawned = await ownProcess(true, () => options.runner.spawn([
        "ssh",
        "-M",
        "-N",
        ...livenessOptions,
        "-o",
        "ControlMaster=yes",
        "-o",
        "ControlPersist=no",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        // OpenSSH keeps this defense in depth; explicit endpoint custody above
        // is the mechanism that proves Tend installed the advertised socket.
        "StreamLocalBindUnlink=yes",
        "-S",
        controlPath,
        "--",
        host,
      ], { captureStderr: true }))
      const masterFailure = readSshMasterFailure(spawned.stderr, spawned.exited, options.timers)
        .catch(() => undefined)
      const nextGeneration = masterGeneration + 1
      child = spawned
      let masterExited = false
      let publishedReady = false
      const startupAbort = new AbortController()
      const exitObserved = spawned.exited.then(
        () => {
          masterExited = true
          startupAbort.abort()
          return "exited" as const
        },
        () => {
          masterExited = true
          startupAbort.abort()
          return "observation-failed" as const
        },
      )
      void exitObserved.then((outcome) => {
        if (!publishedReady || child !== spawned) return
        ready = false
        forwardReady = false
        forwarding = undefined
        if (outcome === "observation-failed") {
          masterExitObservationFailed = true
        } else {
          child = undefined
          start = undefined
          if (!closed) scheduleReconnect()
        }
        if (!closed) onState?.(id, "reconnecting")
      })
      const assertCurrent = (): void => {
        if (closed || child !== spawned || masterExited) {
          throw machineUnavailable(id)
        }
      }
      let forwardInstallationFailed = false
      try {
        let waitedMilliseconds = 0
        for (let attempt = 0; ; attempt += 1) {
          assertCurrent()
          const checked = await runSshCommand(
            ["ssh", "-S", controlPath, "-O", "check", "--", host],
            { signal: startupAbort.signal },
          )
          assertCurrent()
          if (checked.exitCode === 0) {
            let installed: typeof forwardMapping
            try {
              installed = await installForward(startupAbort.signal)
            } catch (error) {
              forwardInstallationFailed = forwardMapping !== undefined
              throw error
            }
            assertCurrent()
            forwardReady =
              installed !== undefined && installed === forwardMapping
            masterGeneration = nextGeneration
            ready = true
            publishedReady = true
            onState?.(id, "ready")
            return
          }
          const delay = cappedExponentialDelay(attempt, 25, 2, 1_000)
          if (waitedMilliseconds + delay >= MASTER_READINESS_WAIT_BUDGET_MS) {
            break
          }
          const slept = await Promise.race([
            pause(delay).then(() => true),
            exitObserved.then(() => false),
          ])
          if (!slept) throw machineUnavailable(id)
          waitedMilliseconds += delay
          assertCurrent()
        }
        throw machineUnavailable(id)
      } catch (error) {
        startupAbort.abort()
        if (child === spawned) child = undefined
        await retireOwnedProcess(spawned)
        if (forwardInstallationFailed && !closed) {
          scheduleReconnect()
        }
        const reason = await masterFailure
        if (reason !== undefined && error instanceof MachineUnavailable) {
          throw new MachineUnavailable({ machineId: id, reason })
        }
        throw error
      }
    })

    const connection: SshConnection & { close(): Promise<void> } = {
      id,
      host,
      controlPath,
      ensureMaster: () => {
        if (
          closed ||
          masterExitObservationFailed ||
          remoteProcessExitObservationFailed
        ) {
          return Promise.reject(machineUnavailable(id))
        }
        isParked = false
        if (ready) return Promise.resolve()
        if (masterRetirement !== undefined) {
          return masterRetirement.then(() => connection.ensureMaster())
        }
        start ??= begin().catch((error) => {
          start = undefined
          throw error
        })
        void start.catch(() => undefined)
        return start
      },
      transportRecovery: {
        snapshot: () => masterGeneration,
        invalidate: invalidateMaster,
      },
      runRemote: async (argv, runOptions) => {
        if (closed) throw machineUnavailable(id)
        await connection.ensureMaster()
        if (closed) throw machineUnavailable(id)
        const generation = masterGeneration
        const result = await runSshCommand(
          ["ssh", "-S", controlPath, "--", host, remoteCommand(argv)],
          runOptions,
        )
        if (closed) throw machineUnavailable(id)
        if (result.exitCode === 255) {
          await invalidateMaster(generation)
          throw machineUnavailable(id)
        }
        return result
      },
      spawnRemote: async (argv) => {
        if (closed) throw machineUnavailable(id)
        await connection.ensureMaster()
        if (
          closed ||
          masterExitObservationFailed ||
          remoteProcessExitObservationFailed
        ) {
          throw machineUnavailable(id)
        }
        const spawned = await ownProcess(false, () => options.runner.spawn(
          [
            "ssh",
            ...livenessOptions,
            "-o",
            "BatchMode=yes",
            "-o",
            "ControlMaster=no",
            "-o",
            "ControlPath=none",
            "--",
            host,
            remoteCommand(argv),
          ],
          { holdStdinOpen: true },
        ))
        const releaseStdin = (
          spawned as SshProcess & { readonly releaseStdin?: unknown }
        ).releaseStdin
        if (typeof releaseStdin !== "function") {
          await retireOwnedProcess(spawned)
          throw machineUnavailable(id)
        }
        const custodyProcess = spawned as SshCustodyProcess
        return custodyProcess
      },
      forward: async (localSocketPath, remoteSocketPath) => {
        const safeSocket = (path: string, local: boolean): boolean =>
          path.startsWith("/") &&
          !/[\u0000-\u001f\u007f:]/.test(path) &&
          (!local || path.length < 100)
        if (
          !safeSocket(localSocketPath, true) ||
          !safeSocket(remoteSocketPath, false)
        ) {
          throw machineUnavailable(id)
        }
        if (
          forwardMapping !== undefined &&
          (forwardMapping.local !== localSocketPath ||
            forwardMapping.remote !== remoteSocketPath)
        ) {
          throw machineUnavailable(id)
        }
        forwardMapping ??= {
          local: localSocketPath,
          remote: remoteSocketPath,
        }
        const grant =
          forwarding ??
          ownTask(owner, async () => {
            await connection.ensureMaster()
            const active = child
            if (closed || !ready || active === undefined) {
              throw machineUnavailable(id)
            }
            try {
              if (!forwardReady || !(await ownedForwardIsLive())) {
                forwardReady = false
                const installed = await installForward()
                if (
                  closed ||
                  installed === undefined ||
                  installed !== forwardMapping ||
                  !ready ||
                  child !== active
                ) {
                  throw machineUnavailable(id)
                }
                forwardReady = true
              }
            } catch (error) {
              if (child === active) {
                await invalidateMaster(masterGeneration)
              }
              throw error
            }
          })
        forwarding = grant
        try {
          await grant
        } finally {
          if (forwarding === grant) forwarding = undefined
        }
      },
      wrapAttach: (command) => {
        if (
          !Array.isArray(command.argv) ||
          command.argv.length === 0 ||
          command.argv.some(
            (word) =>
              typeof word !== "string" ||
              word.length === 0 ||
              word.includes("\0"),
          )
        ) {
          throw new Error("The remote attach command was refused.")
        }
        const assignments = Object.entries(command.env ?? {})
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([name, value]) => {
            if (
              !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ||
              value.includes("\0")
            ) {
              throw new Error("The remote attach command was refused.")
            }
            return `${name}=${value}`
          })
        const remoteArgv =
          assignments.length === 0
            ? command.argv
            : ["/usr/bin/env", ...assignments, ...command.argv]
        return {
          argv: [
            "ssh",
            "-S",
            controlPath,
            /* The local native PTY is not automatically forwarded through
               an explicit SSH remote command. Zellij requires a remote TTY
               to enter raw mode, so interactive attachments must request
               one rather than inheriting the non-interactive RPC channel. */
            "-tt",
            "--",
            host,
            remoteCommand(remoteUserCommand(remoteArgv)),
          ],
        }
      },
      close: () => {
        if (closing !== undefined) return closing
        ready = false
        forwardReady = false
        child = undefined
        closing = (async () => {
          await closeOwner(owner)
          await closeOwner(cleanupCommands)
          if (!retirementFailures.some(failure => failure.master)) await cleanForwardPath()
          const failure = retirementFailures.sort((left, right) =>
            Number(right.master) - Number(left.master) || left.order - right.order)[0]
          if (failure !== undefined) throw failure.error
        })()
        return closing
      },
    }
    const park = (): Promise<void> => {
      isParked = true
      return invalidateMaster(masterGeneration, false)
    }
    return {
      connection,
      recovery: { snapshot: () => masterGeneration, invalidate: (generation: number) => invalidateMaster(generation) },
      forwardedRemote: () => forwardMapping?.remote,
      park,
    }
  }

  const makeConnection = (id: string, host: string): SshConnection & { close(): Promise<void> } => {
    const digest = new Bun.CryptoHasher("sha256").update(id).digest("hex")
    const lanePath = `${runtimeDirectory}/${digest.slice(0, 32)}`
    const interactive = makeLane(id, host, `${lanePath}.ctl`, options.onState)
    const bulk = makeLane(id, host, `${lanePath}.bulk.ctl`, undefined)
    const bulkSocketPath = `${lanePath}.bulk.sock`
    const idleOwner = newOwner()
    const idleWait = options.idleWait
    const idle = idleWait === undefined
      ? Effect.sleep(BULK_IDLE_CLOSE_MS)
      : foreignPromise(signal => idleWait(BULK_IDLE_CLOSE_MS, signal), "settled")
    let holders = 0
    let idleFiber: Fiber.RuntimeFiber<void, never> | undefined
    const parkWhenUnheld = async (): Promise<void> => {
      if (holders > 0) return
      await bulk.park().catch((error: unknown) => report(`[tend] the idle bulk lane of "${id}" could not close:`, error))
    }
    const release = (): void => {
      holders -= 1
      if (holders > 0 || closed) return
      idleFiber = launch(idleOwner, idle.pipe(
        Effect.zipRight(foreignPromise(parkWhenUnheld, "settled")),
        Effect.orDie,
        Effect.interruptible,
      ))
    }
    const hold = (): void => {
      holders += 1
      const waiting = idleFiber
      idleFiber = undefined
      if (waiting !== undefined) sync(Fiber.interruptFork(waiting))
    }
    return {
      ...interactive.connection,
      bulk: {
        socketPath: bulkSocketPath,
        open: async () => {
          const remote = interactive.forwardedRemote()
          if (remote === undefined) throw machineUnavailable(id)
          hold()
          try {
            await bulk.connection.forward(bulkSocketPath, remote)
          } catch (error) {
            release()
            throw error
          }
          let isReleased = false
          return () => {
            if (isReleased) return
            isReleased = true
            release()
          }
        },
        transportRecovery: bulk.recovery,
      },
      close: async () => {
        await closeOwner(idleOwner)
        const outcomes = await Promise.allSettled([interactive.connection.close(), bulk.connection.close()])
        const failure = outcomes.find(outcome => outcome.status === "rejected")
        if (failure !== undefined) throw failure.reason
      },
    }
  }

  const requested = Promise.withResolvers<void>()
  let shutdownFailure: { readonly error: unknown } | undefined
  const scope = options.scope.child(() => { void stop() })

  const closeTransport = (): void => {
    if (closed) return
    closed = true
    identityCache.clear()
    transportAbort.abort()
  }

  scope.runFork(Effect.gen(function*() {
    // Capture the existing daemon fiber runtime once. These resource scopes stay
    // open through dependent release even after DaemonScope admission closes.
    const runtime = yield* Effect.runtime<never>()
    sync = Runtime.runSync(runtime)
    execute = Runtime.runPromise(runtime)
    const lifetime = yield* Effect.scope
    newOwner = () => sync(Scope.fork(lifetime, ExecutionStrategy.parallel))
    identityOwner = newOwner()
    yield* Effect.promise(() => requested.promise)
    if (options.beforeStop !== undefined) {
      const barrier = yield* Effect.exit(Effect.tryPromise({
        try: options.beforeStop,
        catch: error => error,
      }))
      if (Exit.isFailure(barrier)) {
        shutdownFailure = { error: Cause.squash(barrier.cause) }
      }
    }
    closeTransport()
    const drains = [
      ...[...connections.values()].map(entry => () => entry.close()),
      () => closeOwner(identityOwner),
    ]
    const results = yield* Effect.forEach(drains, drain => Effect.exit(Effect.tryPromise({
      try: drain,
      catch: error => error,
    })), { concurrency: "unbounded" })
    const failure = results.find(Exit.isFailure)
    if (failure !== undefined) {
      const error = Cause.squash(failure.cause)
      shutdownFailure = {
        error: shutdownFailure === undefined ? error : new AggregateError(
          [shutdownFailure.error, error], "SSH pool shutdown failed.",
        ),
      }
    }
  }).pipe(Effect.scoped, Effect.uninterruptible))

  function stop(): Promise<void> {
    if (stopping !== undefined) return stopping
    const completion = Promise.withResolvers<void>()
    stopping = completion.promise
    void stopping.catch(() => undefined)
    stopRequested = true
    if (options.beforeStop === undefined) closeTransport()
    requested.resolve()
    void scope.close().then(() => {
      if (shutdownFailure !== undefined) throw shutdownFailure.error
    }).then(completion.resolve, completion.reject)
    return stopping
  }

  return {
    connection: async (host) => {
      if (stopRequested) throw resolutionError()
      const id = await resolveIdentity(host)
      if (stopRequested) throw machineUnavailable(id)
      const existing = connections.get(id)
      if (existing !== undefined) return existing
      const created = makeConnection(id, host)
      connections.set(id, created)
      return created
    },
    stop,
  }
}
