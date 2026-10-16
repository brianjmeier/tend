import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"

import { Cause, Effect, Runtime } from "effect"
import type { DaemonRuntime } from "../runtime/daemon-runtime"

import { SettingsRefusal } from "../../../../packages/tend/src/settings"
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
    value.message.length > 0 &&
    "cause" in value &&
    (value.cause === "settings" || value.cause === "code")
  ) {
    const failed = { ok: false, message: value.message, cause: value.cause } as const
    return "terminal" in value && value.terminal === true ? { ...failed, terminal: true } : failed
  }
  throw new Error("The station discovery worker returned an invalid response.")
}

const failureOf = (response: Extract<StationDiscoveryWorkerResponse, { ok: false }>): Error => {
  if (response.terminal === true) return new CapturedSourceBuildFailure(response.message)
  if (response.cause === "settings") return new SettingsRefusal(response.message)
  return new Error(response.message)
}

export const settleStationDiscoveryResponse = (parsed: unknown): unknown => {
  const response = decodeResponse(parsed)
  if (!response.ok) throw failureOf(response)
  return response.value
}

const workerStopped = (): Error =>
  new Error("The station discovery worker stopped unexpectedly.")
const workerResponseInvalid = (): Error =>
  new Error("The station discovery worker returned an invalid response.")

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
          stderr: "inherit",
        }),
      ),
      timeoutMs,
      (child) => Effect.promise(() => child.exited),
    )
    if (exitCode !== 0) {
      return yield* Effect.fail(workerStopped())
    }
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
  }).pipe(Effect.scoped)

export class StationDiscoveryWorkerCancelled extends Error {
  constructor() {
    super("The station discovery worker was cancelled.")
    this.name = "StationDiscoveryWorkerCancelled"
  }
}

const raised = (error: unknown): unknown => {
  if (!Runtime.isFiberFailure(error)) return error
  const cause = error[Runtime.FiberFailureCauseId]
  return Cause.isInterruptedOnly(cause) ? new StationDiscoveryWorkerCancelled() : Cause.squash(cause)
}

export const invokeStationDiscoveryWorker = (
  request: StationDiscoveryWorkerRequest,
  options: { readonly runtime: DaemonRuntime; readonly timeoutMs?: number; readonly spawn?: DiscoveryWorkerSpawn },
): Promise<unknown> =>
  options.runtime.runPromise(
    workerJob(request, options.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS, options.spawn ?? ((spawnOptions) => Bun.spawn(spawnOptions))),
  ).catch((error: unknown) => { throw raised(error) })
