import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"

import {
  CONTEXT_DISCOVERY_WORKER_FLAG,
  SIDECAR_ENTRY_SYMBOL_KEY,
  SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY,
  type ContextDiscoveryWorkerRequest,
  type ContextDiscoveryWorkerResponse,
} from "./context-discovery-worker-protocol"

const MAXIMUM_WORKER_RESPONSE_BYTES = 100 * 1024 * 1024
/* Generous: a large context tree legitimately takes the worker seconds.
   But a wedged worker must never freeze hosting — every consumer awaits
   this job, and the single-flight poll would coalesce onto it forever.
   Expiry kills the child and speaks; the next poll retries fresh. */
const DEFAULT_WORKER_TIMEOUT_MS = 120_000

const workerCommand = (
  requestPath: string,
  responsePath: string,
): string[] => {
  const arguments_ = [
    CONTEXT_DISCOVERY_WORKER_FLAG,
    requestPath,
    responsePath,
  ]
  const enteredThroughSidecar =
    Reflect.get(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY)) === true
  if (!enteredThroughSidecar) {
    return [
      process.execPath,
      join(import.meta.dir, "sidecar-entry.ts"),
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
      throw new Error("The context discovery worker bundle path is invalid.")
    }
    return [process.execPath, externalBundle, ...arguments_]
  }
  return Bun.main.startsWith("/$bunfs/")
    ? [process.execPath, ...arguments_]
    : [process.execPath, Bun.main, ...arguments_]
}

const decodeResponse = (value: unknown): ContextDiscoveryWorkerResponse => {
  if (typeof value !== "object" || value === null || !("ok" in value)) {
    throw new Error("The context discovery worker returned an invalid response.")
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
    return { ok: false, message: value.message }
  }
  throw new Error("The context discovery worker returned an invalid response.")
}

/**
 * Run one bounded discovery job outside the long-lived daemon. Bun's build
 * graph retains native memory after every call; process lifetime is the only
 * reliable release boundary in Bun 1.3.5.
 */
export const invokeContextDiscoveryWorker = async (
  request: ContextDiscoveryWorkerRequest,
  options?: { readonly timeoutMs?: number },
): Promise<unknown> => {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS
  const directory = await mkdtemp(join(tmpdir(), "tend-context-discovery-"))
  const requestPath = join(directory, "request.json")
  const responsePath = join(directory, "response.json")
  try {
    await writeFile(requestPath, JSON.stringify(request), { mode: 0o600 })
    const child = Bun.spawn({
      cmd: workerCommand(requestPath, responsePath),
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    const wedged = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              "The context discovery worker exceeded its time budget.",
            ),
          ),
        timeoutMs,
      )
    })
    let exitCode: number
    try {
      exitCode = await Promise.race([child.exited, wedged])
    } catch (error) {
      child.kill()
      await child.exited.catch(() => undefined)
      throw error
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (exitCode !== 0) {
      throw new Error("The context discovery worker stopped unexpectedly.")
    }
    const responseStats = await stat(responsePath).catch(() => undefined)
    if (
      responseStats === undefined ||
      !responseStats.isFile() ||
      responseStats.size > MAXIMUM_WORKER_RESPONSE_BYTES
    ) {
      throw new Error(
        "The context discovery worker returned an invalid response.",
      )
    }
    const response = decodeResponse(
      JSON.parse(await readFile(responsePath, "utf8")) as unknown,
    )
    if (!response.ok) throw new Error(response.message)
    return response.value
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
