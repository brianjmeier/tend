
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
import { inform, report } from "../runtime/report"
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
  readonly exited: Promise<number>
  readonly stderr?: ReadableStream<Uint8Array>
  readonly releaseStdin?: () => void
  kill(signal?: "SIGTERM" | "SIGKILL"): void
}

export type SshCustodyProcess = SshProcess & {
  releaseStdin(): void
}

export type SshProcessRunner = SshCommandRunner & {
  spawn(
    argv: readonly string[],
    options?: { readonly holdStdinOpen?: true; readonly captureStderr?: true },
  ): SshProcess
}

const SSH_MASTER_DIAGNOSTIC_LIMIT_BYTES = 16 * 1024
const GCLOUD_NEEDS_SIGN_IN = /^ERROR: \(gcloud\.[a-z0-9_.-]+\) (?:There was a problem (?:refreshing your current auth tokens|refreshing auth tokens for account \S+|reauthenticating while refreshing your current auth tokens): |You do not currently have an active account selected\.|Please run:\n\n\s*\$ gcloud auth login\n\nto complete reauthentication\.)/m

const PROXY_TIMED_OUT_BEFORE_BANNER = /^(?:Connection timed out during banner exchange|kex_exchange_identification: )/m

export const classifySshMasterFailure = (
  stderr: string,
): ConnectionFailureReason | undefined => {
  if (GCLOUD_NEEDS_SIGN_IN.test(stderr)) return "auth-required"
  if (PROXY_TIMED_OUT_BEFORE_BANNER.test(stderr)) return "slow-proxy"
  return undefined
}

const MUX_HANDOFF_REFUSED = /^mux_client_request_session: send fds failed/m

const SSH_COMMAND_FAILURES: readonly (readonly [RegExp, string])[] = [
  [MUX_HANDOFF_REFUSED, "The shared SSH connection could not take another command."],
  [/^mux_client_request_session: session request failed: Session open refused by peer/m, "The SSH server refused another session on the shared connection."],
  [/^Control socket connect\(/m, "The shared SSH connection was gone."],
  [/^mux_client_request_session: read from master failed: /m, "The shared SSH connection dropped mid-command."],
]

export const sshCommandFailureOf = (stderr: string): Error =>
  new Error(SSH_COMMAND_FAILURES.find(([pattern]) => pattern.test(stderr))?.[1] ?? "SSH failed without a recognised reason.")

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
  /** A cancelled caller joins the shared startup, then is refused before
   * dispatch. One caller's signal never retires a master others may use. */
  ensureMaster(signal?: AbortSignal): Promise<void>
  /** Present on the owned pool connection. Optional so bounded provisioner
   *  adapters need not pretend to own a ControlMaster generation. */
  readonly transportRecovery?: TransportRecovery
  runRemote(
    argv: readonly string[],
    options?: {
      readonly stdin?: Uint8Array | string
      readonly signal?: AbortSignal
      readonly timeoutMs?: number
    },
  ): Promise<SshCommandResult>
  /** A dedicated non-multiplexed channel whose held-open stdin is an EOF
   *  tether to local custody. Callers explicitly release the remote owner;
   *  exact remote retirement remains the partition fallback. */
  spawnRemote(argv: readonly string[], options?: { readonly signal?: AbortSignal; readonly captureStderr?: true }): Promise<SshCustodyProcess>
  forward(localSocketPath: string, remoteSocketPath: string, options?: { readonly signal?: AbortSignal }): Promise<void>
  readonly bulk?: SshBulkLane
  wrapAttach(
    command: import("../../../../packages/tend/src/index").AttachCommand,
  ): import("../../../../packages/tend/src/index").AttachCommand
}

export type SshBulkLane = {
  readonly socketPath: string
  open(): Promise<() => void>
  readonly transportRecovery: TransportRecovery
}

export type TransportRecovery = {
  snapshot(): number
  invalidate(generation: number): Promise<void>
  failure(): ConnectionFailureReason | undefined
  restoreForward(generation: number): Promise<boolean>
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
const SSH_CONNECT_BUDGET_MS = 30_000
const MASTER_READINESS_WAIT_BUDGET_MS = SSH_CONNECT_BUDGET_MS
const MASTER_REDIAL_CAP_MS = 30_000
export const BULK_IDLE_CLOSE_MS = 3 * 60_000
export const sshLivenessOptions = (policy: HeartbeatPolicy): readonly string[] => [
  "-o",
  `ServerAliveInterval=${Math.max(1, Math.round(policy.intervalMs / 1_000))}`,
  "-o",
  `ServerAliveCountMax=${policy.missesBeforeDead}`,
  "-o",
  `ConnectTimeout=${SSH_CONNECT_BUDGET_MS / 1_000}`,
]
export const SSH_LIVENESS_OPTIONS: readonly string[] = sshLivenessOptions(DEFAULT_HEARTBEAT_POLICY)
const CONTROL_PATH_MAXIMUM_BYTES = 104 - 17 - 1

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

export const createSshConnectionPool = (options: {
  scope: DaemonScope
  beforeStop?: () => Promise<void>
  runner: SshProcessRunner
  timers: Timers
  now: () => number
  uid?: number
  pid?: number
  platform?: NodeJS.Platform
  stateDirectory?: string
  runtimeDirectory?: string
  sleep?: (milliseconds: number) => Promise<void>
  remoteCommandTimeoutMs?: number
  onState?: (id: string, state: "ready" | "reconnecting") => void
  heartbeat?: HeartbeatPolicy
  idleWait?: (milliseconds: number, signal: AbortSignal) => Promise<void>
}): SshConnectionPool => {
  const livenessOptions = sshLivenessOptions(options.heartbeat ?? DEFAULT_HEARTBEAT_POLICY)
  const uid = options.uid ?? process.getuid?.() ?? 0
  const pid = options.pid ?? process.pid
  const platform = options.platform ?? process.platform
  const installation = options.stateDirectory === undefined
    ? ""
    : `-${new Bun.CryptoHasher("sha256").update(options.stateDirectory).digest("hex").slice(0, 12)}`
  const runtimeDirectory = options.runtimeDirectory ?? `/tmp/tend-ssh-${uid}${installation}`
  const sleep = options.sleep ?? Bun.sleep
  const remoteCommandTimeoutMs = options.remoteCommandTimeoutMs ?? 60_000
  const connections = new Map<
    string,
    SshConnection & { close(): Promise<void> }
  >()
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
    let requestedForward:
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
    const cleanupCommands = newOwner()
    let closing: Promise<void> | undefined
    let isParked = false
    let failure: ConnectionFailureReason | undefined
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

    const installForward = async (
      signal?: AbortSignal,
    ): Promise<typeof forwardMapping> => {
      const mapping = forwardMapping
      if (mapping === undefined) return undefined
      await prepareSocketPath(mapping.local)
      if (signal?.aborted) throw machineUnavailable(id)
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
      if (signal?.aborted) throw machineUnavailable(id)
      if (result.exitCode !== 0) throw machineUnavailable(id)
      const installed = await inspectForwardPath(mapping.local)
      if (signal?.aborted) throw machineUnavailable(id)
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
            if (failure === "auth-required") return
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
      void retirement.then(clear, () => undefined)
      return retirement
    }

    let forwardRestore: Promise<boolean> | undefined
    const restoreForward = (generation: number): Promise<boolean> => {
      if (forwarding !== undefined) return forwarding.then(() => true, () => false)
      if (closed || !ready || generation !== masterGeneration || forwardMapping === undefined) return Promise.resolve(false)
      forwardRestore ??= ownTask(owner, async () => {
        const startedAt = options.now()
        const active = child
        const current = () => !closed && ready && child === active && generation === masterGeneration
        const checked = await runSshCommand(["ssh", "-S", controlPath, "-O", "check", "--", host])
        if (checked.exitCode !== 0 || !current()) return false
        forwardReady = false
        const installed = await installForward()
        if (installed === undefined || installed !== forwardMapping || !current()) return false
        forwardReady = true
        inform(`[tend] the forward to "${id}" was missing; it was re-opened in ${options.now() - startedAt} ms and the SSH master stayed up.`)
        return true
      }).catch(() => false).finally(() => {
        forwardRestore = undefined
      })
      return forwardRestore
    }

    const heldElsewhere = (detail: string): Error =>
      new MachineUnavailable({ machineId: id, reason: "local", cause: new Error(detail) })

    const masterPidOf = (checked: SshCommandResult): string | undefined =>
      checked.exitCode === 0 ? /^Master running \(pid=([1-9][0-9]{0,9})\)/m.exec(checked.stderr)?.[1] : undefined

    const parentOf = async (masterPid: string): Promise<SshCommandResult> => {
      try {
        return await runSshCommand(["/bin/ps", "-o", "ppid=", "-p", masterPid])
      } catch (error) {
        throw heldElsewhere(`Who started the SSH master (ssh pid ${masterPid}) could not be read: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const retireOrphanedMaster = async (): Promise<void> => {
      await preparePaths()
      const observed = await inspectForwardPath(controlPath)
      if (observed === undefined || !sameSocket(controlPath, observed) || await probeForwardSocket(controlPath) === "stale") return
      const checkMaster = () => runSshCommand(["ssh", "-S", controlPath, "-O", "check", "--", host])
      const masterPid = masterPidOf(await checkMaster())
      if (masterPid === undefined) throw heldElsewhere(`A live SSH master that did not answer a check holds this machine's control path at ${controlPath}.`)
      if (platform !== "darwin") throw heldElsewhere(`A live SSH master (pid ${masterPid}) already holds this machine's control path.`)
      const parent = await parentOf(masterPid)
      if (parent.exitCode !== 0) return
      const parentPid = parent.stdout.trim()
      if (!/^\d+$/.test(parentPid)) throw heldElsewhere(`Who started the SSH master (ssh pid ${masterPid}) could not be read.`)
      if (parentPid === String(pid)) throw heldElsewhere(`This Tend (pid ${pid}) already holds an SSH master (ssh pid ${masterPid}) on this machine's control path.`)
      if (parentPid !== "1") throw heldElsewhere(`Another program (pid ${parentPid}) still holds this machine's SSH connection (ssh pid ${masterPid}).`)
      if (masterPidOf(await checkMaster()) !== masterPid) throw heldElsewhere(`The SSH master on this machine's control path changed while it was being checked (ssh pid ${masterPid}).`)
      await runSshCommand(["ssh", "-S", controlPath, "-O", "exit", "--", host])
      for (let attempt = 0; attempt < 10 && await probeForwardSocket(controlPath) === "live"; attempt += 1) {
        await pause(cappedExponentialDelay(attempt, 25, 2, 1_000))
      }
      if (await probeForwardSocket(controlPath) === "live") throw heldElsewhere(`The SSH connection an earlier Tend left open (ssh pid ${masterPid}) did not close when asked.`)
    }

    const begin = (): Promise<void> => ownTask(owner, async () => {
      if (closed) throw machineUnavailable(id)
      await retireOrphanedMaster()
      if (closed) throw machineUnavailable(id)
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
            failure = undefined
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
        failure = reason
        if (reason !== undefined && error instanceof MachineUnavailable) {
          throw new MachineUnavailable({ machineId: id, reason })
        }
        throw error
      }
    })

    const carry = async (
      argv: Parameters<SshConnection["runRemote"]>[0],
      runOptions: Parameters<SshConnection["runRemote"]>[1],
    ): Promise<SshCommandResult> => {
      if (closed || runOptions?.signal?.aborted) throw machineUnavailable(id)
      await connection.ensureMaster(runOptions?.signal)
      if (closed || runOptions?.signal?.aborted) throw machineUnavailable(id)
      const generation = masterGeneration
      const shared = await runSshCommand(
        ["ssh", "-S", controlPath, "--", host, remoteCommand(argv)],
        runOptions,
      )
      if (closed || runOptions?.signal?.aborted) throw machineUnavailable(id)
      if (shared.exitCode !== 255) return shared
      if (!MUX_HANDOFF_REFUSED.test(shared.stderr)) {
        await invalidateMaster(generation)
        throw new MachineUnavailable({ machineId: id, cause: sshCommandFailureOf(shared.stderr) })
      }
      const direct = await runSshCommand(
        ["ssh", ...livenessOptions, "-o", "BatchMode=yes", "-o", "ControlMaster=no", "-o", "ControlPath=none", "--", host, remoteCommand(argv)],
        runOptions,
      )
      if (closed || runOptions?.signal?.aborted) throw machineUnavailable(id)
      if (direct.exitCode === 255) throw new MachineUnavailable({ machineId: id, cause: sshCommandFailureOf(direct.stderr) })
      return direct
    }

    const transportRecovery: TransportRecovery = {
      snapshot: () => masterGeneration,
      invalidate: (generation) => invalidateMaster(generation),
      failure: () => failure,
      restoreForward,
    }
    const connection: SshConnection & { close(): Promise<void> } = {
      id,
      host,
      controlPath,
      ensureMaster: (signal) => {
        if (
          closed ||
          signal?.aborted ||
          masterExitObservationFailed ||
          remoteProcessExitObservationFailed
        ) {
          return Promise.reject(machineUnavailable(id))
        }
        isParked = false
        if (ready) return Promise.resolve()
        if (masterRetirement !== undefined) {
          return masterRetirement.then(() => connection.ensureMaster(signal))
        }
        start ??= begin().catch((error) => {
          start = undefined
          throw error
        })
        void start.catch(() => undefined)
        /* This startup belongs to the pool, not this caller. Join it, then
         * refuse a cancelled caller before it can dispatch a remote command. */
        return signal === undefined ? start : start.then(() => {
          if (signal.aborted) throw machineUnavailable(id)
        })
      },
      transportRecovery,
      runRemote: (argv, runOptions) => carry(argv, runOptions),
      spawnRemote: async (argv, spawnOptions) => {
        const signal = spawnOptions?.signal
        if (closed || signal?.aborted) throw machineUnavailable(id)
        await connection.ensureMaster(signal)
        if (
          closed ||
          signal?.aborted ||
          masterExitObservationFailed ||
          remoteProcessExitObservationFailed
        ) {
          throw machineUnavailable(id)
        }
        const spawned = await ownProcess(false, () => {
          /* The owner may schedule acquisition after the caller's abort.
           * Refuse at the synchronous spawn edge, before systemd-run can
           * outlive the grant lease that authorized it. */
          if (closed || signal?.aborted) throw machineUnavailable(id)
          return options.runner.spawn([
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
          ], { holdStdinOpen: true, ...(spawnOptions?.captureStderr === true ? { captureStderr: true as const } : {}) })
        })
        if (signal?.aborted) {
          /* A synchronous runner may abort reentrantly after creating the
           * child. Join that exact child before the lease may release. */
          await retireOwnedProcess(spawned)
          throw machineUnavailable(id)
        }
        const releaseStdin = (
          spawned as SshProcess & { readonly releaseStdin?: unknown }
        ).releaseStdin
        if (typeof releaseStdin !== "function") {
          await retireOwnedProcess(spawned)
          throw machineUnavailable(id)
        }
        if (signal?.aborted) {
          await retireOwnedProcess(spawned)
          throw machineUnavailable(id)
        }
        const custodyProcess = spawned as SshCustodyProcess
        return custodyProcess
      },
      forward: async (localSocketPath, remoteSocketPath, forwardOptions) => {
        const signal = forwardOptions?.signal
        const safeSocket = (path: string, local: boolean): boolean =>
          path.startsWith("/") &&
          !/[\u0000-\u001f\u007f:]/.test(path) &&
          (!local || path.length < 100)
        if (
          signal?.aborted ||
          !safeSocket(localSocketPath, true) ||
          !safeSocket(remoteSocketPath, false)
        ) {
          throw machineUnavailable(id)
        }
        if ([forwardMapping, requestedForward].some(mapping => mapping !== undefined &&
          (mapping.local !== localSocketPath || mapping.remote !== remoteSocketPath))) {
          throw machineUnavailable(id)
        }
        requestedForward ??= { local: localSocketPath, remote: remoteSocketPath }
        let claimedMapping = false
        /* Existing persistent callers keep their original readiness rule:
         * the master is ready only once its requested forward is installed.
         * A cancellable caller defers the mapping until startup joins, so
         * its aborted lease cannot leave a late forward behind. */
        if (signal === undefined && forwardMapping === undefined) {
          forwardMapping = requestedForward
          claimedMapping = true
        }
        const grant =
          forwarding ??
          ownTask(owner, async () => {
            /* Do not publish the requested mapping before master startup:
             * `begin()` would otherwise install it after this caller aborts. */
            await connection.ensureMaster(signal)
            if (signal?.aborted) throw machineUnavailable(id)
            const active = child
            if (closed || !ready || active === undefined) {
              throw machineUnavailable(id)
            }
            if (forwardMapping === undefined) {
              forwardMapping = requestedForward
              claimedMapping = true
            }
            try {
              if (!forwardReady || !(await ownedForwardIsLive())) {
                if (signal?.aborted) throw machineUnavailable(id)
                forwardReady = false
                const installed = await installForward(signal)
                if (
                  closed ||
                  signal?.aborted ||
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
              if (signal?.aborted && claimedMapping) forwardMapping = undefined
              if (child === active) {
                await invalidateMaster(masterGeneration)
              }
              throw error
            }
          })
        forwarding = grant
        try {
          await grant
          if (signal?.aborted) {
            if (claimedMapping && forwardMapping?.local === localSocketPath && forwardMapping.remote === remoteSocketPath) {
              forwardMapping = undefined
              forwardReady = false
              if (ready) await invalidateMaster(masterGeneration)
            }
            throw machineUnavailable(id)
          }
        } finally {
          if (forwarding === grant) {
            forwarding = undefined
            requestedForward = undefined
          }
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
      recovery: transportRecovery,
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
