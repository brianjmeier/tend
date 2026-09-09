/**
 * The preview: run Bun's bundler over a draft the way the daemon's compilers
 * do — the entry for the daemon (`--target=bun`, the SDK external), the view
 * for the browser (React, the icons, the kit and the shared `@ui/` layer
 * external) — and hand back what it said, as a fact.
 *
 * It runs `bun build` in a bounded child, never in this process: the
 * daemon keeps its own builds out of process because the bundler retains
 * native memory per build, and a copied context should not undo that.
 *
 * This is a preview, not the activation. `tend.contexts.load` compiles the
 * captured source again with the daemon's own fences and reports the view
 * separately in its receipt; that receipt is the authority.
 */
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Tend } from "tend"

import { ENTRY, VIEW } from "./templates"
import type { CompileFacts } from "./types"

export type Compiler = (draft: { readonly directory: string }) => Promise<CompileFacts>

export type BunCompilerOptions = {
  /** The bun executable; absent uses the `bun` on PATH. */
  readonly bun?: string
  readonly timeoutMs?: number
  readonly maxOutputBytes?: number
}

/** What the daemon's builds keep outside a bundle. */
export const ENTRY_EXTERNALS: readonly string[] = ["tend", "tend/*"]
export const VIEW_EXTERNALS: readonly string[] = ["react", "react/*", "react-dom", "react-dom/*", "lucide-react", "tend/*", "@ui/*"]

export const MAXIMUM_DETAIL = 1_000

const ANSI = /\u001b\[[0-9;]*m/g

/** The bundler's own sentences — every `error:` line with the location
 *  beneath it — as one bounded line. */
export const compileDetailOf = (output: string): string => {
  const lines = output.replace(ANSI, "").split("\n").map((line) => line.trim())
  const facts: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    if (!line.startsWith("error:")) continue
    const next = lines[index + 1]
    facts.push(line.slice("error:".length).trim() + (next?.startsWith("at ") ? ` ${next}` : ""))
  }
  const detail =
    (facts.length > 0 ? facts.join("; ") : lines.filter((line) => line.length > 0).join(" ")) ||
    "the bundler exited without a message"
  return detail.length > MAXIMUM_DETAIL ? `${detail.slice(0, MAXIMUM_DETAIL - 1)}…` : detail
}

const exists = async (path: string): Promise<boolean> => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

const drain = async (stream: ReadableStream<Uint8Array>, maximum: number): Promise<string> => {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let captured = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (captured >= maximum) continue
      const kept = value.byteLength <= maximum - captured ? value : value.slice(0, maximum - captured)
      chunks.push(kept)
      captured += kept.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** One bounded child through `tend.manage`: this activation owns it, a
 *  timeout ends it, and retirement tears it down. */
const runBounded = (
  tend: Pick<Tend, "manage">,
  argv: readonly string[],
  bounds: { readonly timeoutMs: number; readonly maxOutputBytes: number },
): Promise<{ exitCode: number; stdout: string; stderr: string }> =>
  tend.manage(() => {
    const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const completed = Promise.all([child.exited, drain(child.stdout, bounds.maxOutputBytes), drain(child.stderr, bounds.maxOutputBytes)])
    let settled = false
    void completed.then(
      () => {
        settled = true
      },
      () => {
        settled = true
      },
    )
    let timeOut!: (error: Error) => void
    const timer = setTimeout(() => timeOut(new Error(`${argv[0]} timed out after ${bounds.timeoutMs}ms.`)), bounds.timeoutMs)
    const result = Promise.race([
      completed.then(([exitCode, stdout, stderr]) => ({ exitCode, stdout, stderr })),
      new Promise<never>((_, reject) => {
        timeOut = reject
      }),
    ]).finally(() => clearTimeout(timer))
    return {
      result,
      teardown: async () => {
        clearTimeout(timer)
        if (!settled) child.kill("SIGKILL")
        await completed.catch(() => {})
      },
    }
  })

const externals = (specifiers: readonly string[]): string[] => specifiers.flatMap((specifier) => ["--external", specifier])

export const bunCompiler = (tend: Pick<Tend, "manage">, options: BunCompilerOptions = {}): Compiler => {
  const bun = options.bun ?? "bun"
  const bounds = { timeoutMs: options.timeoutMs ?? 30_000, maxOutputBytes: options.maxOutputBytes ?? 1_024 * 1_024 }
  return async ({ directory }) => {
    const outdir = await mkdtemp(join(tmpdir(), "tend-context-preview-"))
    try {
      const builds: Array<readonly [string, readonly string[]]> = [[ENTRY, ["--target=bun", ...externals(ENTRY_EXTERNALS)]]]
      if (await exists(join(directory, VIEW))) builds.push([VIEW, ["--target=browser", ...externals(VIEW_EXTERNALS)]])
      for (const [file, flags] of builds) {
        const run = await runBounded(tend, [bun, "build", join(directory, file), "--format=esm", "--outdir", join(outdir, file), ...flags], bounds)
        if (run.exitCode !== 0) return { status: "failed", detail: `${file}: ${compileDetailOf(`${run.stderr}\n${run.stdout}`)}` }
      }
      return { status: "compiles" }
    } finally {
      await rm(outdir, { recursive: true, force: true })
    }
  }
}
