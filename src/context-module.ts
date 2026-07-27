/**
 * How a directory of source files becomes a module Tend can import.
 *
 * Two questions live here and nowhere else: **has this context changed**, and
 * **what does its code get to import**. They are one concern because they are
 * the same seam read from either side — the reload loop asks the first several
 * times a second, and only the answer "yes" ever reaches the second.
 *
 * A context is bundled, not resolved, so `effect` and `tend` are not packages
 * on disk: the plugin below synthesizes them. `tend` is synthesized *from*
 * `./context-surface`, the module the tsconfigs map `"tend"` at, so the names a
 * context may import and the names it actually receives are one list read twice
 * rather than two lists that agree until they don't.
 */

import * as EffectModule from "effect"
import { readFile, readdir, stat } from "node:fs/promises"
import { extname, join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import * as contextSurface from "./context-surface"

/** What counts as a context's source — a change to one of these is a reload. */
export const contextSourceExtensions = new Set([
  ".cjs",
  ".js",
  ".json",
  ".jsx",
  ".mjs",
  ".ts",
  ".tsx",
])

const effectRuntimeSymbol = Symbol.for("tend.context.effect-runtime")
const tendRuntimeSymbol = Symbol.for("tend.context.tend-runtime")
Reflect.set(globalThis, effectRuntimeSymbol, EffectModule)
Reflect.set(globalThis, tendRuntimeSymbol, contextSurface)

const runtimeModuleSource = (
  symbolKey: string,
  runtime: Readonly<Record<string, unknown>>,
) => [
  `const runtime = globalThis[globalThis.Symbol.for(${JSON.stringify(symbolKey)})]`,
  `if (runtime === undefined) throw new Error("Tend context runtime is unavailable.")`,
  ...Object.keys(runtime)
    .filter((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))
    .map(
      (name) =>
        `export const ${name} = runtime[${JSON.stringify(name)}]`,
    ),
].join("\n")

/**
 * The names a bundled context receives from `tend` — read off
 * `./context-surface` rather than restated, which is the whole reason that
 * module exports its two functions as values and everything else as types. A
 * module namespace has a key for a value export and none for a type export, so
 * the injection list *is* the authored surface, and neither can move without
 * the other.
 */
export const contextRuntimeValueExports: readonly string[] = Object.freeze(
  Object.keys(contextSurface),
)

const contextRuntimeModules = new Map([
  [
    "effect",
    runtimeModuleSource(
      "tend.context.effect-runtime",
      EffectModule,
    ),
  ],
  [
    "tend",
    runtimeModuleSource("tend.context.tend-runtime", contextSurface),
  ],
])

/**
 * The bundler refuses a value this surface does not export — but only once the
 * value is *used*. An import specifier nothing references is elided before
 * exports are resolved, so `import { ContextCommandError } from "tend"` with no
 * use of it builds clean and says nothing.
 *
 * That is not a hole, because the other half covers it: `check-types` maps
 * `"tend"` at `context-surface.ts`, where an unexported name fails whether it is
 * used or not. Used values are caught here, unused ones there, and the pair is
 * complete. Worth knowing before someone writes a test that imports a forbidden
 * name to prove this guard works, watches it pass, and concludes the guard is
 * broken — it is the sabotage that was elided, not the plugin that was asleep.
 */
export const contextBuildPlugin: Bun.BunPlugin = {
  name: "tend-context-runtime",
  setup(build) {
    build.onResolve({ filter: /^(effect|tend)$/ }, ({ path }) => ({
      namespace: "tend-context-runtime",
      path,
    }))
    build.onLoad(
      { filter: /.*/, namespace: "tend-context-runtime" },
      ({ path }) => ({
        contents: contextRuntimeModules.get(path) ?? "",
        loader: "js",
      }),
    )
  },
}

/**
 * Bundles one context entry, or rejects with what the bundler actually said.
 *
 * Bun names the file, the line, and the symbol — `No matching export in
 * "tend-context-runtime:tend" for import "ContextCommandError"` — and that
 * sentence is the difference between fixing an import and guessing at one. It
 * arrives either as an `AggregateError` of build messages or, when the build
 * merely fails, in `logs`; both flatten to a single line here so the caller has
 * one string to carry, and a bundler that says nothing at all still leaves the
 * old sentence behind rather than an empty one.
 */
export const buildContextModule = async (
  entryPath: string,
): Promise<Bun.BuildArtifact> => {
  let build: Bun.BuildOutput
  try {
    build = await Bun.build({
      entrypoints: [entryPath],
      format: "esm",
      packages: "bundle",
      plugins: [contextBuildPlugin],
      splitting: false,
      sourcemap: "none",
      target: "bun",
    })
  } catch (error) {
    throw new Error(describeBuildFailure(error))
  }
  const output = build.outputs[0]
  if (!build.success || output === undefined) {
    throw new Error(describeBuildFailure(build.logs))
  }
  return output
}

/**
 * Imports a bundled context, or rejects with what its top level threw.
 *
 * A context's commands are declared while the module evaluates, so a rejected
 * command id — and anything else an author's top level throws — surfaces here
 * rather than at the bundler. Summarising it away is not a crash but a
 * **downgrade**: "context entry could not be loaded" is perfectly accurate and
 * reads identically for a typo'd id, a missing file and a bad import, which
 * leaves the one fact worth having on the floor.
 *
 * The two sentences stay distinct on purpose. Failing to *build* and failing to
 * *run the top level* are different jobs for whoever has to fix it, so the
 * prefix says which happened before the underlying message says why.
 */
export const loadContextModule = async (
  artifactPath: string,
): Promise<{ readonly default?: unknown }> => {
  try {
    return (await import(pathToFileURL(artifactPath).href)) as {
      readonly default?: unknown
    }
  } catch (error) {
    throw new Error(describeFailure("context entry could not be loaded", error))
  }
}

/**
 * One sentence out of whatever was thrown, under a heading that says which
 * step failed. A bundler that says nothing, and a module that throws something
 * with no message, both leave the heading standing alone rather than trailing
 * an empty colon.
 */
const describeFailure = (heading: string, reason: unknown): string => {
  const messages = failureMessagesOf(reason)
    .map((message) => messageTextOf(message).trim())
    .filter((message) => message.length > 0)
  return messages.length === 0
    ? heading
    : `${heading}: ${messages.join("; ")}`
}

/**
 * The text of a thrown thing, without the class name in front of it.
 * `String(error)` would render "Error: …" and Bun's own build messages
 * "BuildMessage: …", which is a word about the machinery wedged into the
 * middle of a sentence addressed to an author.
 */
const messageTextOf = (value: unknown): string => {
  if (typeof value === "string") return value
  if (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof (value as { readonly message: unknown }).message === "string"
  ) {
    return (value as { readonly message: string }).message
  }
  return String(value)
}

const describeBuildFailure = (reason: unknown): string =>
  describeFailure("context build failed", reason)

const failureMessagesOf = (reason: unknown): readonly unknown[] => {
  if (Array.isArray(reason)) return reason
  if (reason instanceof AggregateError && Array.isArray(reason.errors)) {
    return reason.errors
  }
  return reason === undefined || reason === null ? [] : [reason]
}

export interface ContextSourceFingerprinter {
  (contextDirectory: string): Promise<string>
  /**
   * Narrows the cache to the directories a sweep just found. Contexts are
   * created and deleted while the daemon runs, and a cache keyed by directory
   * otherwise remembers every one of them for as long as the process lives.
   */
  readonly retain: (contextDirectories: ReadonlySet<string>) => void
}

/**
 * Answers "did this context's source change" for the reload loop.
 *
 * The honest answer — hash every byte — reads every source file of every
 * context several times a second for an answer that is almost always "no". So
 * the walk collects each file's size and modification time first, and a tree
 * whose stamps match the last look is answered from the cache with nothing
 * read.
 *
 * **A write that preserves both the byte length and the modification time is
 * therefore invisible.** That is a chosen trade, not an oversight: it takes a
 * deliberate `utimes` to produce, an editor saving a file does not, and
 * `context-module.test.ts` states the blind spot as plainly as it states the
 * saving so neither can be lost quietly.
 *
 * That claim was false while this compared `mtimeMs`, and the correction is
 * worth keeping because the reasoning was sound and the premise was not. A
 * millisecond is not a hard thing to write inside twice: an agent editing a
 * context file, a formatter, a codegen step all do. The stamps now carry
 * `mtimeNs`, which every filesystem this runs on already stored and only the
 * stat call was discarding — so "a deliberate `utimes`" is now true rather than
 * merely reassuring, and the accepted trade is the one that was actually
 * accepted.
 *
 * The cache belongs to the fingerprinter, and a fingerprinter belongs to a
 * runtime — two runtimes over one directory do not answer for each other.
 */
export const createContextSourceFingerprinter =
  (): ContextSourceFingerprinter => {
    const cache = new Map<
      string,
      { readonly stamp: string; readonly fingerprint: string }
    >()

    const fingerprint = async (
      contextDirectory: string,
    ): Promise<string> => {
      const sourcePaths: string[] = []

      const visit = async (directory: string): Promise<void> => {
        const entries = await readdir(directory, { withFileTypes: true })
        entries.sort((left, right) => left.name.localeCompare(right.name))
        for (const entry of entries) {
          const path = join(directory, entry.name)
          if (entry.isDirectory()) {
            await visit(path)
          } else if (
            entry.isFile() &&
            contextSourceExtensions.has(extname(entry.name))
          ) {
            sourcePaths.push(path)
          }
        }
      }

      await visit(contextDirectory)

      /* `mtimeNs`, not `mtimeMs`. `mtimeMs` truncates to the millisecond while
         every filesystem this runs on — APFS here, overlayfs on the container —
         stores nanoseconds, so the resolution was being thrown away by the stat
         call rather than by the disk. Measured: twelve back-to-back writes of
         equal byte length gave two distinct `mtimeMs` values and ten distinct
         `mtimeNs` ones.

         It is a BigInt, so it is held as a string: the stamp is compared through
         `JSON.stringify`, which refuses to serialize a BigInt outright. */
      const stamps: Array<readonly [string, string, number]> = []
      for (const path of sourcePaths) {
        const { mtimeNs, size } = await stat(path, { bigint: true })
        stamps.push([
          relative(contextDirectory, path),
          mtimeNs.toString(),
          Number(size),
        ])
      }
      const stamp = JSON.stringify(stamps)
      const cached = cache.get(contextDirectory)
      if (cached?.stamp === stamp) {
        return cached.fingerprint
      }

      const sources: Array<readonly [string, string]> = []
      for (const path of sourcePaths) {
        sources.push([
          relative(contextDirectory, path),
          await readFile(path, "utf8"),
        ])
      }
      const hashed = String(Bun.hash(JSON.stringify(sources)))
      cache.set(contextDirectory, { stamp, fingerprint: hashed })
      return hashed
    }

    return Object.assign(fingerprint, {
      retain: (contextDirectories: ReadonlySet<string>) => {
        for (const contextDirectory of cache.keys()) {
          if (!contextDirectories.has(contextDirectory)) {
            cache.delete(contextDirectory)
          }
        }
      },
    })
  }
