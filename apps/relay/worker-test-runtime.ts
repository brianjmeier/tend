import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { RelayUnderTest } from "./relay-suite"

type LocalWorkerRuntimeOptions = {
  readonly port: number
  readonly persistenceLabel: string
  readonly publicUrl: string
  readonly homes: readonly string[]
  readonly variables?: Readonly<Record<string, string>>
  readonly externalUrl?: string
}

const healthy = async (url: string): Promise<boolean> => {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1_000) })
    return response.ok
  } catch {
    return false
  }
}

export class LocalWorkerRuntime {
  private child: ReturnType<typeof Bun.spawn> | undefined
  private url: string | undefined
  private reason: string | undefined
  private persistencePath: string | undefined

  constructor(private readonly options: LocalWorkerRuntimeOptions) {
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
        ...(process.env.TEND_TEST_NO_INSTALL === "1" ? ["--no-install"] : []),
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
      this.child = Bun.spawn(args, {
        cwd: import.meta.dir,
        stdout: "ignore",
        stderr: "inherit",
        stdin: "ignore",
        env: { ...process.env, CI: "1" },
      })
    } catch (error) {
      this.reason = `wrangler could not start: ${error instanceof Error ? error.message : String(error)}`
      return
    }

    const deadline = Date.now() + 110_000
    while (Date.now() < deadline) {
      if (await healthy(candidate)) {
        this.url = candidate
        return
      }
      if (this.child.exitCode !== null) break
      await Bun.sleep(500)
    }
    this.reason = "wrangler dev did not answer /health within its startup deadline"
  }

  async stop(): Promise<void> {
    this.child?.kill()
    if (this.child !== undefined) await this.child.exited
    if (this.persistencePath !== undefined) {
      await rm(this.persistencePath, { recursive: true, force: true })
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
        const body = (await (await fetch(`${url}/health`)).json()) as { homes: number }
        return this.options.homes.slice(0, body.homes)
      },
    }
  }
}
