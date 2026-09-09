/**
 * The preview: run Bun's bundler over a draft with the daemon's fences —
 * the entry for the daemon (`target: "bun"`, the SDK's three doors
 * external, `tend/testing` refused), the view for the browser (React, the
 * icons and the kit external; `node:`, the bare builtins and the daemon
 * SDK refused anywhere in the view's graph; `@ui/` resolved against the
 * shared ui roots the daemon probes; the served size bound) — and hand
 * back what it said, as a fact.
 *
 * It runs in a bounded child, never in this process: the daemon keeps its
 * own builds out of process because the bundler retains native memory per
 * build, and a copied context should not undo that. The child is the
 * script below, written next to the build output; it uses `Bun.build` with
 * plugins because the fences are refusals a command line cannot spell.
 *
 * This is a preview, not the activation, and not the daemon's compiler:
 * that lives in `apps/daemon/src/contexts/context-view.ts` and
 * `context-build.ts`, reachable from copy-owned code only once CA-03 ships
 * its harness and documented command. Until then this mirrors its fences
 * (tables kept below, each naming its source) and differs in what it does
 * not do: the styles pipeline, and the full import chain in a refusal —
 * here the refusal names the importing file and the specifier. The load
 * receipt is the authority.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises"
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

/** The doors the daemon synthesizes for an entry (`context-build.ts`,
 *  `builtinModules`); anything else under `tend/` resolves as Bun resolves
 *  and fails with Bun's own sentence. */
export const ENTRY_EXTERNALS: readonly string[] = ["tend", "tend/terminals", "tend/agents"]
/** What the renderer serves a view at import time
 *  (`packages/protocol/src/context-view-surface.ts`, `CONTEXT_VIEW_MODULES`). */
export const VIEW_EXTERNALS: readonly string[] = ["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom", "lucide-react", "tend/kit"]
/** The daemon SDK a view may never reach (`DAEMON_SDK_SPECIFIERS`). */
export const DAEMON_SDK_SPECIFIERS: readonly string[] = ["tend", "tend/terminals", "tend/agents", "tend/testing"]
/** The user's shared component layer (`SHARED_UI_ALIAS`) and where the
 *  daemon looks for it: inside the tree first, then beside the contexts
 *  root the directory sits under (`context-view-resolution.ts`). */
export const SHARED_UI_ALIAS = "@ui/"
/** What a built view may weigh (`MAXIMUM_CONTEXT_VIEW_BYTES`). */
export const MAXIMUM_CONTEXT_VIEW_BYTES = 512 * 1024
/** The daemon's sentence for an entry that imports its test kit. */
export const TESTING_REFUSAL = "tend/testing serves your tests — a running context must not import it."

export const MAXIMUM_DETAIL = 1_000

const ANSI = /\u001b\[[0-9;]*m/g

/** The bundler's own sentences — every `error:` line with the location
 *  beneath it — as one bounded line. Used when the child died instead of
 *  answering. */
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

/** The tables the child fences with, handed over as its second argument. */
export type PreviewTables = {
  readonly entry: string
  readonly view: string
  readonly entryExternals: readonly string[]
  readonly viewExternals: readonly string[]
  readonly daemonSdkSpecifiers: readonly string[]
  readonly sharedUiAlias: string
  readonly sharedUiRoots: readonly string[]
  readonly maximumViewBytes: number
  readonly testingRefusal: string
}

/** The daemon's probe order for `@ui/…`: the carried copy inside the tree,
 *  then the `ui` directory beside the contexts root the draft sits under. */
export const sharedUiRootsFor = (directory: string): readonly string[] => [join(directory, ".tend-ui"), join(directory, "..", "..", "ui")]

/**
 * The child. Plain JavaScript for `bun` to run, kept free of template
 * literals so it can live in one; it prints one JSON line — the
 * `CompileFacts` — and exits 0 whenever it could answer at all.
 */
export const PREVIEW_WORKER = String.raw`
const { builtinModules } = await import("node:module")
const { realpath, stat } = await import("node:fs/promises")
const { isAbsolute, join, relative } = await import("node:path")
const [directory, encoded] = Bun.argv.slice(2)
const tables = JSON.parse(encoded)
const diagnosticRoot = await realpath(directory)

const isFile = async (path) => {
  try { return (await stat(path)).isFile() } catch { return false }
}
const where = (importer) => (importer === "" ? tables.view : isAbsolute(importer) ? relative(diagnosticRoot, importer) : importer)
const bareBuiltins = new Set(builtinModules.filter((specifier) => !specifier.startsWith("node:")))
const daemonSdk = new Set(tables.daemonSdkSpecifiers)

/* Exactly the table's specifiers stay outside the bundle — the daemon
   claims them by name; Bun's own external option would also cover every
   subpath, and "tend/anything" must fail as it fails at activation. */
const externals = (name, specifiers) => {
  const table = new Set(specifiers)
  return {
    name,
    setup(build) {
      build.onResolve({ filter: /.*/ }, ({ path }) => (table.has(path) ? { path, external: true } : undefined))
    },
  }
}

/* The entry's fence (context-build.ts): the test kit is refused by name and
   by its installed path; the doors are external; the rest resolves as Bun
   resolves. */
const entryFence = {
  name: "tend-builtin-modules",
  setup(build) {
    build.onResolve({ filter: /^tend\/testing$/ }, () => { throw new Error(tables.testingRefusal) })
    build.onResolve({ filter: /types\/modules\/packages\/tend\/src\/testing(\.ts)?$/ }, () => { throw new Error(tables.testingRefusal) })
  },
}

/* The shared layer (context-view-resolution.ts): a plain descending path
   under the first probe root that holds it, or the daemon's sentence. */
const sharedUi = {
  name: "tend-context-view-shared-ui",
  setup(build) {
    build.onResolve({ filter: new RegExp("^" + tables.sharedUiAlias.replace("/", "\\/")) }, async ({ path }) => {
      const rest = path.slice(tables.sharedUiAlias.length)
      const segments = rest.split("/")
      if (rest.length === 0 || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
        throw new Error('"' + path + '" is not a shared component path — the alias takes a plain path inside the shared ui directory, like "@ui/button".')
      }
      for (const root of tables.sharedUiRoots) {
        const base = join(root, ...segments)
        for (const candidate of [base, base + ".tsx", base + ".ts", join(base, "index.tsx"), join(base, "index.ts")]) {
          if (await isFile(candidate)) return { path: candidate }
        }
      }
      const authored = tables.sharedUiRoots[tables.sharedUiRoots.length - 1]
      throw new Error('The view imports "' + path + '", but ' + join(authored, ...segments) + ".tsx (or .ts) does not exist in the shared ui directory.")
    })
  },
}

/* The view-world fence (context-view.ts): nothing the view's graph reaches
   may touch node:, a bare builtin, or the daemon SDK — the browser target
   would stub them silently. The refusal names the importing file. */
const viewFence = {
  name: "tend-context-view-world-fence",
  setup(build) {
    const refuse = (specifier, importer, remedy) => { throw new Error(where(importer) + " -> " + specifier + " -- " + remedy) }
    const browserRemedy = (specifier) => "a view renders in the browser, where " + specifier + " does not exist; do that work in tend.context.ts and put its result in the draw."
    build.onResolve({ filter: /^node:/ }, ({ path, importer }) => refuse(path, importer, browserRemedy(path)))
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      if (bareBuiltins.has(path)) return refuse(path, importer, browserRemedy(path))
      if (daemonSdk.has(path)) return refuse(path, importer, "the daemon SDK does not reach the browser; a view receives its data through the draw and answers through dispatch.")
      return undefined
    })
  },
}

/* Bun re-encodes a resolver error's non-ASCII as Latin-1; a sentence that
   decodes back cleanly is put back the way it was thrown. */
const restored = (text) => {
  if (!/^[\u0000-\u00ff]*$/.test(text) || !/[\u0080-\u00ff]/.test(text)) return text
  const decoded = Buffer.from(text, "latin1").toString("utf8")
  return decoded.includes("\ufffd") ? text : decoded
}

const describe = (messages) => {
  const sentences = []
  for (const message of messages) {
    if (message && message.level !== undefined && message.level !== "error") continue
    const text = restored(message && typeof message.message === "string" ? message.message : String(message))
    const position = message && message.position && message.position.line > 0 ? " at " + where(message.position.file) + ":" + message.position.line + ":" + message.position.column : ""
    sentences.push(text.trim() + position)
  }
  return sentences.join("; ") || "the bundler exited without a message"
}

const build = async (file, options) => {
  let output
  try {
    output = await Bun.build({ entrypoints: [join(directory, file)], format: "esm", packages: "bundle", splitting: false, sourcemap: "none", throw: false, ...options })
  } catch (error) {
    return { status: "failed", detail: file + ": " + describe(error instanceof AggregateError ? error.errors : [error]) }
  }
  const first = output.outputs[0]
  if (!output.success || first === undefined) return { status: "failed", detail: file + ": " + describe(output.logs) }
  return { status: "compiles", bytes: (await first.arrayBuffer()).byteLength }
}

let facts = await build(tables.entry, { target: "bun", plugins: [entryFence, externals("tend-entry-externals", tables.entryExternals)] })
if (facts.status === "compiles" && (await isFile(join(directory, tables.view)))) {
  facts = await build(tables.view, { target: "browser", plugins: [externals("tend-context-view-runtime", tables.viewExternals), sharedUi, viewFence] })
  if (facts.status === "compiles" && facts.bytes > tables.maximumViewBytes) {
    facts = { status: "failed", detail: tables.view + ": context view is " + facts.bytes + " bytes built, and at most " + tables.maximumViewBytes + " cross the daemon socket" }
  }
}
process.stdout.write(JSON.stringify(facts.status === "compiles" ? { status: "compiles" } : facts))
`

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

const isCompileFacts = (value: unknown): value is CompileFacts =>
  typeof value === "object" &&
  value !== null &&
  ((value as { status?: unknown }).status === "compiles" ||
    ((value as { status?: unknown }).status === "failed" && typeof (value as { detail?: unknown }).detail === "string"))

const bounded = (detail: string): string => (detail.length > MAXIMUM_DETAIL ? `${detail.slice(0, MAXIMUM_DETAIL - 1)}…` : detail)

export const previewTablesFor = (directory: string): PreviewTables => ({
  entry: ENTRY,
  view: VIEW,
  entryExternals: ENTRY_EXTERNALS,
  viewExternals: VIEW_EXTERNALS,
  daemonSdkSpecifiers: DAEMON_SDK_SPECIFIERS,
  sharedUiAlias: SHARED_UI_ALIAS,
  sharedUiRoots: sharedUiRootsFor(directory),
  maximumViewBytes: MAXIMUM_CONTEXT_VIEW_BYTES,
  testingRefusal: TESTING_REFUSAL,
})

export const bunCompiler = (tend: Pick<Tend, "manage">, options: BunCompilerOptions = {}): Compiler => {
  const bun = options.bun ?? "bun"
  const bounds = { timeoutMs: options.timeoutMs ?? 30_000, maxOutputBytes: options.maxOutputBytes ?? 1_024 * 1_024 }
  return async ({ directory }) => {
    const workdir = await mkdtemp(join(tmpdir(), "tend-context-preview-"))
    try {
      const worker = join(workdir, "preview.ts")
      await writeFile(worker, PREVIEW_WORKER)
      const run = await runBounded(tend, [bun, worker, directory, JSON.stringify(previewTablesFor(directory))], bounds)
      let answer: unknown
      try {
        answer = JSON.parse(run.stdout)
      } catch {
        answer = undefined
      }
      if (run.exitCode === 0 && isCompileFacts(answer)) {
        return answer.status === "compiles" ? answer : { status: "failed", detail: bounded(answer.detail) }
      }
      return { status: "failed", detail: bounded(`the preview exited ${run.exitCode}: ${compileDetailOf(`${run.stderr}\n${run.stdout}`)}`) }
    } finally {
      await rm(workdir, { recursive: true, force: true })
    }
  }
}
