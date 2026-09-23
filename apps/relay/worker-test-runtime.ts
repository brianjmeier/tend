import { afterAll, describe } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { RelayUnderTest } from "./relay-suite"
import { realTimers, type Timers } from "../../packages/protocol/src/timers"

type LocalWorkerRuntimeOptions = {
  readonly port: number
  readonly persistenceLabel: string
  readonly publicUrl: string
  readonly homes: readonly string[]
  readonly variables?: Readonly<Record<string, string>>
  readonly externalUrl?: string
}

type WorkerProcess = {
  readonly exitCode: number | null
  readonly exited: Promise<number>
  readonly stderr: ReadableStream<Uint8Array>
  kill(): void
}

type WorkerPlatform = {
  spawn(args: string[]): WorkerProcess
  fetch(url: string, options?: RequestInit): Promise<Response>
  now(): number
  sleep(ms: number): Promise<void>
  /** The clock the stderr drain's bounds run on. */
  readonly timers: Timers
}

const platform: WorkerPlatform = {
  spawn: (args) => Bun.spawn(args, {
    cwd: import.meta.dir,
    stdout: "ignore",
    stderr: "pipe",
    stdin: "ignore",
    env: { ...process.env, CI: "1" },
  }),
  fetch: (url, options) => fetch(url, options),
  now: () => Date.now(),
  sleep: async (ms) => { await Bun.sleep(ms) },
  timers: realTimers,
}

const missingBinary = "error: Could not find an existing 'wrangler' binary to run. Stopping because --no-install was passed."

const bounded = async <T>(promise: Promise<T>, timeoutMs: number, timers: Timers): Promise<T> => {
  let timer: unknown
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = timers.setTimeout(() => reject(new Error("wrangler stderr did not close within its deadline")), timeoutMs)
      }),
    ])
  } finally {
    timers.clearTimeout(timer)
  }
}

/** Drain continuously, but retain only a bounded diagnostic tail. */
const drainStderr = (stream: ReadableStream<Uint8Array>, timers: Timers) => {
  const reader = stream.getReader()
  let cancelled = false
  const result = (async () => {
    const decoder = new TextDecoder()
    let tail = ""
    let truncated = false
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      tail += decoder.decode(value, { stream: true })
      if (tail.length > 16_384) {
        tail = tail.slice(-16_384)
        truncated = true
      }
    }
    tail += decoder.decode()
    if (cancelled) throw new Error("wrangler stderr was incomplete")
    return `${truncated ? "[earlier stderr truncated]\n" : ""}${tail}`.trim()
  })()
  // Observe early reader failures; finish() still reports them to the caller.
  void result.catch(() => {})
  let cancellation: Promise<void> | undefined
  return {
    async finish(timeoutMs: number): Promise<string> {
      try {
        return await bounded(result, Math.max(0, timeoutMs), timers)
      } catch (error) {
        cancelled = true
        cancellation ??= bounded(reader.cancel(), 1_000, timers)
        try {
          await cancellation
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], "Worker stderr collection and cancellation failed")
        }
        throw error
      }
    },
  }
}

const healthy = async (url: string, io: WorkerPlatform): Promise<boolean> => {
  try {
    const response = await io.fetch(`${url}/health`, { signal: AbortSignal.timeout(1_000) })
    return response.ok
  } catch {
    return false
  }
}

export class LocalWorkerRuntime {
  private child: WorkerProcess | undefined
  private url: string | undefined
  private reason: string | undefined
  private persistencePath: string | undefined
  private diagnostics: ReturnType<typeof drainStderr> | undefined

  constructor(
    private readonly options: LocalWorkerRuntimeOptions,
    private readonly io: WorkerPlatform = platform,
  ) {
    this.url = options.externalUrl
  }

  async start(): Promise<void> {
    if (this.url !== undefined) return
    const candidate = `http://127.0.0.1:${this.options.port}`
    try {
      this.persistencePath = await mkdtemp(join(tmpdir(), `${this.options.persistenceLabel}-`))
      const variables = {
        TEND_RELAY_PUBLIC_URL: this.options.publicUrl,
        ALLOWED_HOMES: this.options.homes.join(","),
        ...this.options.variables,
      }
      const args = [
        "bunx",
        "--no-install",
        "wrangler",
        "dev",
        "--port",
        String(this.options.port),
        "--ip",
        "127.0.0.1",
        ...Object.entries(variables).flatMap(([key, value]) => ["--var", `${key}:${value}`]),
        "--persist-to",
        this.persistencePath,
        "--log-level",
        "error",
      ]
      this.child = this.io.spawn(args)
      this.diagnostics = drainStderr(this.child.stderr, this.io.timers)
    } catch (error) {
      throw new Error(`wrangler could not start: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }

    const deadline = this.io.now() + 110_000
    while (this.io.now() < deadline) {
      if (this.child.exitCode !== null) {
        const diagnostic = await this.diagnostics?.finish(Math.min(1_000, deadline - this.io.now()))
        if (this.child.exitCode !== 0 && diagnostic === missingBinary) {
          this.reason = diagnostic
          return
        }
        throw new Error(`wrangler dev exited with code ${this.child.exitCode}: ${diagnostic}`)
      }
      if (await healthy(candidate, this.io)) {
        this.url = candidate
        return
      }
      await this.io.sleep(500)
    }
    throw new Error("wrangler dev did not answer /health within its startup deadline")
  }

  async stop(): Promise<void> {
    try {
      this.child?.kill()
      if (this.child !== undefined) await this.child.exited
      await this.diagnostics?.finish(1_000)
    } finally {
      if (this.persistencePath !== undefined) {
        await rm(this.persistencePath, { recursive: true, force: true })
      }
    }
  }

  isAvailable(): boolean {
    return this.url !== undefined
  }

  unavailableReason(): string | undefined {
    return this.reason
  }

  readonly relay = (): RelayUnderTest => {
    if (this.url === undefined) throw new Error(this.reason ?? "no worker")
    const url = this.url
    return {
      url,
      wsUrl: url.replace(/^http/, "ws"),
      publicUrl: this.options.publicUrl,
      homes: async () => {
        const body = (await (await this.io.fetch(`${url}/health`)).json()) as { homes: number }
        return this.options.homes.slice(0, body.homes)
      },
    }
  }
}

/** Register only after startup has decided which runtime the suite can use. */
export const withLocalWorker = async (
  name: string,
  runtime: LocalWorkerRuntime,
  registerSuite: () => void,
): Promise<void> => {
  try {
    await runtime.start()
  } catch (error) {
    try {
      await runtime.stop()
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Worker startup and cleanup failed")
    }
    throw error
  }
  const skipped = !runtime.isAvailable()
  if (skipped) await runtime.stop()
  const label = skipped ? `${name} (skipped: ${runtime.unavailableReason()})` : name
  describe.skipIf(skipped)(label, () => {
    if (!skipped) afterAll(async () => { await runtime.stop() })
    registerSuite()
  })
}
