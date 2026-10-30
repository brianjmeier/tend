import { afterAll, describe } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { realTimers, type Timers } from "../../packages/protocol/src/timers"

export type RelayUnderTest = {
  readonly url: string
  readonly wsUrl: string
  readonly publicUrl: string
}

type LocalWorkerRuntimeOptions = {
  readonly persistenceLabel: string
  readonly publicUrl: string
  readonly variables?: Readonly<Record<string, string>>
  readonly externalUrl?: string
  readonly config?: string
}

export type WorkerProcess = {
  readonly pid: number
  readonly exitCode: number | null
  readonly exited: Promise<number>
  readonly stderr: ReadableStream<Uint8Array>
}

export type WorkerSignal = "SIGTERM" | "SIGKILL"

export type WorkerPlatform = {
  spawn(args: string[]): WorkerProcess
  kill(pid: number, signal: WorkerSignal): void
  freePort(): number
  listenerOf(port: number): Promise<string | undefined>
  onExit(stop: () => void): () => void
  fetch(url: string, options?: RequestInit): Promise<Response>
  now(): number
  sleep(ms: number): Promise<void>
  readonly timers: Timers
}

const listenerOf = async (port: number): Promise<string | undefined> => {
  const run = async (args: string[]): Promise<string> => {
    const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore", stdin: "ignore" })
    const [output] = await Promise.all([new Response(child.stdout).text(), child.exited])
    return output.trim()
  }
  try {
    const pids = (await run(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"])).split("\n").filter((pid) => pid !== "")
    if (pids.length === 0) return undefined
    const described = await run(["ps", "-o", "pid=,command=", "-p", pids.join(",")])
    return described === "" ? `pid ${pids.join(", ")}` : described.split("\n").map((line) => `pid ${line.trim()}`).join("; ")
  } catch {
    return undefined
  }
}

const onExit = (stop: () => void): (() => void) => {
  const remove = () => {
    process.off("exit", stop)
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
  }
  const onSignal = (signal: NodeJS.Signals) => {
    stop()
    remove()
    process.kill(process.pid, signal)
  }
  process.on("exit", stop)
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  return remove
}

export const localWorkerPlatform: WorkerPlatform = {
  spawn: (args) => Bun.spawn(args, {
    cwd: import.meta.dir,
    stdout: "ignore",
    stderr: "pipe",
    stdin: "ignore",
    detached: true,
    env: { ...process.env, CI: "1" },
  }),
  kill: (pid, signal) => { process.kill(pid, signal) },
  freePort: () => {
    const probe = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } })
    const port = probe.port
    probe.stop(true)
    return port
  },
  listenerOf,
  onExit,
  fetch: (url, options) => fetch(url, options),
  now: () => Date.now(),
  sleep: async (ms) => { await Bun.sleep(ms) },
  timers: realTimers,
}

const missingBinary = "error: Could not find an existing 'wrangler' binary to run. Stopping because --no-install was passed."
const addressInUse = "Address already in use"
const groupGone = new Set(["ESRCH", "EPERM"])
const stopGraceMs = 5_000
const releaseDeadlineMs = 2_000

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
  private port: number | undefined
  private url: string | undefined
  private reason: string | undefined
  private persistencePath: string | undefined
  private diagnostics: ReturnType<typeof drainStderr> | undefined
  private forgetExit: (() => void) | undefined

  constructor(
    private readonly options: LocalWorkerRuntimeOptions,
    private readonly io: WorkerPlatform = localWorkerPlatform,
  ) {
    this.url = options.externalUrl
  }

  async start(): Promise<void> {
    if (this.url !== undefined) return
    try {
      this.persistencePath = await mkdtemp(join(tmpdir(), `${this.options.persistenceLabel}-`))
    } catch (error) {
      throw new Error(`wrangler could not start: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
    if (await this.launch(await this.choosePort()) !== "address in use") return
    await this.release()
    const port = await this.choosePort()
    if (await this.launch(port) !== "address in use") return
    throw new Error(`wrangler dev could not bind 127.0.0.1:${port}: it is answered by ${await this.io.listenerOf(port) ?? "a process lsof could not name"}`)
  }

  private async choosePort(): Promise<number> {
    const first = this.io.freePort()
    if (await this.io.listenerOf(first) === undefined) return first
    const second = this.io.freePort()
    const listener = await this.io.listenerOf(second)
    if (listener === undefined) return second
    throw new Error(`127.0.0.1:${second} is already answered by ${listener}`)
  }

  private async launch(port: number): Promise<"started" | "skipped" | "address in use"> {
    const candidate = `http://127.0.0.1:${port}`
    let child: WorkerProcess
    let diagnostics: ReturnType<typeof drainStderr>
    try {
      const variables = {
        TEND_RELAY_PUBLIC_URL: this.options.publicUrl,
        ...this.options.variables,
      }
      const args = [
        "bunx",
        "--no-install",
        "wrangler",
        "dev",
        "--config",
        this.options.config ?? "wrangler.toml",
        "--port",
        String(port),
        "--ip",
        "127.0.0.1",
        ...Object.entries(variables).flatMap(([key, value]) => ["--var", `${key}:${value}`]),
        "--persist-to",
        this.persistencePath ?? "",
        "--log-level",
        "error",
      ]
      child = this.io.spawn(args)
      this.child = child
      this.port = port
      const group = child.pid
      this.forgetExit = this.io.onExit(() => { this.signalGroup(group, "SIGKILL") })
      diagnostics = drainStderr(child.stderr, this.io.timers)
      this.diagnostics = diagnostics
    } catch (error) {
      throw new Error(`wrangler could not start: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }

    const deadline = this.io.now() + 110_000
    while (this.io.now() < deadline) {
      if (child.exitCode !== null) {
        const diagnostic = await diagnostics.finish(Math.min(1_000, deadline - this.io.now()))
        if (child.exitCode !== 0 && diagnostic === missingBinary) {
          this.reason = diagnostic
          return "skipped"
        }
        if (diagnostic.includes(addressInUse)) return "address in use"
        throw new Error(`wrangler dev exited with code ${child.exitCode}: ${diagnostic}`)
      }
      if (await healthy(candidate, this.io)) {
        this.url = candidate
        return "started"
      }
      await this.io.sleep(500)
    }
    throw new Error("wrangler dev did not answer /health within its startup deadline")
  }

  private signalGroup(group: number, signal: WorkerSignal): void {
    try {
      this.io.kill(-group, signal)
    } catch (error) {
      if (!groupGone.has(String((error as { code?: unknown }).code))) throw error
    }
  }

  private async exitedWithin(child: WorkerProcess, ms: number): Promise<boolean> {
    let timer: unknown
    try {
      return await Promise.race([
        child.exited.then(() => true),
        new Promise<boolean>((resolve) => { timer = this.io.timers.setTimeout(() => resolve(false), ms) }),
      ])
    } finally {
      this.io.timers.clearTimeout(timer)
    }
  }

  private async release(): Promise<void> {
    const child = this.child
    const port = this.port
    this.child = undefined
    this.port = undefined
    if (child === undefined) return
    this.signalGroup(child.pid, "SIGTERM")
    await this.exitedWithin(child, stopGraceMs)
    this.signalGroup(child.pid, "SIGKILL")
    await child.exited
    this.forgetExit?.()
    this.forgetExit = undefined
    await this.diagnostics?.finish(1_000)
    if (port === undefined || this.url === undefined) return
    const deadline = this.io.now() + releaseDeadlineMs
    let listener = await this.io.listenerOf(port)
    while (listener !== undefined && this.io.now() < deadline) {
      await this.io.sleep(100)
      listener = await this.io.listenerOf(port)
    }
    if (listener !== undefined) {
      throw new Error(`127.0.0.1:${port} is still answered after the worker stopped: ${listener}`)
    }
  }

  async stop(): Promise<void> {
    try {
      await this.release()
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
    }
  }
}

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
