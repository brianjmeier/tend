import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"

import { Cause, Effect, Runtime } from "effect"
import type { DaemonRuntime } from "../runtime/daemon-runtime"

import { useBoundedSubprocess, SubprocessExceededBudget } from "../runtime/disposable-subprocess"
import {
  CapturedSourceBuildFailure,
  STATION_DISCOVERY_WORKER_FLAG,
  SIDECAR_ENTRY_SYMBOL_KEY,
  SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY,
  type StationDiscoveryWorkerRequest,
  type StationDiscoveryWorkerResponse,
} from "./station-discovery-worker-protocol"

const MAXIMUM_WORKER_RESPONSE_BYTES = 100 * 1024 * 1024
/* Generous: a large station tree legitimately takes the worker seconds.
   But a wedged worker must never freeze hosting — every consumer awaits
   this job, and the single-flight poll would coalesce onto it forever.
   Expiry kills the child and speaks; the next poll retries fresh. */
const DEFAULT_WORKER_TIMEOUT_MS = 120_000

const workerCommand = (
  requestPath: string,
  responsePath: string,
): string[] => {
  const arguments_ = [
    STATION_DISCOVERY_WORKER_FLAG,
    requestPath,
    responsePath,
  ]
  const enteredThroughSidecar =
    Reflect.get(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY)) === true
  if (!enteredThroughSidecar) {
    return [
      process.execPath,
      join(import.meta.dir, "../bootstrap/sidecar-entry.ts"),
      ...arguments_,
    ]
  }
  const externalBundle = Reflect.get(
    globalThis,
    Symbol.for(SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY),
  )
  if (externalBundle !== undefined) {
    if (
      typeof externalBundle !== "string" ||
      !isAbsolute(externalBundle) ||
      externalBundle.includes("\0")
    ) {
      throw new Error("The station discovery worker bundle path is invalid.")
    }
    return [process.execPath, externalBundle, ...arguments_]
  }
  return Bun.main.startsWith("/$bunfs/")
    ? [process.execPath, ...arguments_]
    : [process.execPath, Bun.main, ...arguments_]
}

const decodeResponse = (value: unknown): StationDiscoveryWorkerResponse => {
  if (typeof value !== "object" || value === null || !("ok" in value)) {
    throw new Error("The station discovery worker returned an invalid response.")
  }
  if (value.ok === true && "value" in value) {
    return { ok: true, value: value.value }
  }
  if (
    value.ok === false &&
    "message" in value &&
    typeof value.message === "string" &&
    value.message.length > 0
  ) {
    return "terminal" in value && value.terminal === true ? { ok: false, message: value.message, terminal: true } : { ok: false, message: value.message }
  }
  throw new Error("The station discovery worker returned an invalid response.")
}

/** A worker's parsed response as its caller receives it: the answered
 *  value, or the refusal raised — a terminal build failure by its own class. */
export const settleStationDiscoveryResponse = (parsed: unknown): unknown => {
  const response = decodeResponse(parsed)
  if (!response.ok) throw response.terminal === true ? new CapturedSourceBuildFailure(response.message) : new Error(response.message)
  return response.value
}

/** The speakable refusals a discovery job can end with. They stay plain
 *  `Error`s on purpose: every consumer narrates them across the wire, and
 *  the sentences are part of the surface. */
const workerStopped = (): Error =>
  new Error("The station discovery worker stopped unexpectedly.")
const workerResponseInvalid = (): Error =>
  new Error("The station discovery worker returned an invalid response.")

/** Starts the worker process for one job; `Bun.spawn` unless a test wraps it
 *  to hold the very child the bracket owns. */
export type DiscoveryWorkerSpawn = (options: {
  readonly cmd: string[]
  readonly stdin: "ignore"
  readonly stdout: "ignore"
  readonly stderr: "inherit"
}) => Bun.Subprocess

const workerJob = (
  request: StationDiscoveryWorkerRequest,
  timeoutMs: number,
  spawn: DiscoveryWorkerSpawn,
): Effect.Effect<unknown, Error | SubprocessExceededBudget> =>
  Effect.gen(function* () {
    /* The scratch directory is a second bracket: acquired before the child,
       removed after it — on every path, including a killed worker. */
    const directory = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => mkdtemp(join(tmpdir(), "tend-station-discovery-")),
        catch: (error) => error as Error,
      }),
      (owned) =>
        Effect.promise(async () => {
          await rm(owned, { recursive: true, force: true })
        }),
    )
    const requestPath = join(directory, "request.json")
    const responsePath = join(directory, "response.json")
    yield* Effect.tryPromise({
      try: () =>
        writeFile(requestPath, JSON.stringify(request), { mode: 0o600 }),
      catch: (error) => error as Error,
    })
    const exitCode = yield* useBoundedSubprocess(
      Effect.sync(() =>
        spawn({
          cmd: workerCommand(requestPath, responsePath),
          stdin: "ignore",
          stdout: "ignore",
          /* Straight into the daemon log: a station file that prints while
             it is evaluated, or a worker that dies, leaves its words. */
          stderr: "inherit",
        }),
      ),
      timeoutMs,
      (child) => Effect.promise(() => child.exited),
    )
    if (exitCode !== 0) {
      return yield* Effect.fail(workerStopped())
    }
    /* A vanished or unreadable response is the same refusal as a bad one. */
    const responseStats = yield* Effect.tryPromise({
      try: () => stat(responsePath),
      catch: () => workerResponseInvalid(),
    })
    if (
      !responseStats.isFile() ||
      responseStats.size > MAXIMUM_WORKER_RESPONSE_BYTES
    ) {
      return yield* Effect.fail(workerResponseInvalid())
    }
    const raw = yield* Effect.tryPromise({
      try: () => readFile(responsePath, "utf8"),
      catch: () => workerResponseInvalid(),
    })
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return yield* Effect.fail(workerResponseInvalid())
    }
    return yield* Effect.try({ try: () => settleStationDiscoveryResponse(parsed), catch: (error) => error as Error })
    /* The outer scope owns the scratch directory: its release runs when the
       whole job settles, however it settles. The subprocess bracket inside
       carries its own scope. */
  }).pipe(Effect.scoped)

/**
 * Run one bounded discovery job outside the long-lived daemon. Bun's build
 * graph retains native memory after every call; process lifetime is the only
 * reliable release boundary in Bun 1.3.5. The child, its deadline, and the
 * scratch directory are managed as one bracket (`useBoundedSubprocess`); a
 * wedged worker is killed and spoken about, never parked on.
 */
/** The failure as the job raised it — a caller tells a terminal build failure from a lost worker by its class, which the fiber's own wrapper would hide. */
const raised = (error: unknown): unknown =>
  Runtime.isFiberFailure(error) ? Cause.squash(error[Runtime.FiberFailureCauseId]) : error

export const invokeStationDiscoveryWorker = (
  request: StationDiscoveryWorkerRequest,
  options: { readonly runtime: DaemonRuntime; readonly timeoutMs?: number; readonly spawn?: DiscoveryWorkerSpawn },
): Promise<unknown> =>
  options.runtime.runPromise(
    workerJob(request, options.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS, options.spawn ?? ((spawnOptions) => Bun.spawn(spawnOptions))),
  ).catch((error: unknown) => { throw raised(error) })
