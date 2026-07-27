/**
 * How a directory of source files becomes a module Tend can import.
 *
 * Two questions live here and nowhere else: **has this context changed**, and
 * **what does its code get to import**. They are one concern because they are
 * the same seam read from either side — the reload loop asks the first several
 * times a second, and only the answer "yes" ever reaches the second.
 *
 * A context is bundled, not resolved, so `effect` and `tend` are not packages
 * on disk: the plugin below synthesizes them.
 */

import * as EffectModule from "effect"
import { readFile, readdir, stat } from "node:fs/promises"
import { extname, join, relative } from "node:path"
import { defineContext } from "./context"
import { defineContextCommand } from "./context-command"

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
Reflect.set(globalThis, tendRuntimeSymbol, {
  defineContext,
  defineContextCommand,
})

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

/** The names a bundled context receives from `tend`. */
export const contextRuntimeValueExports: readonly string[] = Object.freeze(
  Object.keys({ defineContext, defineContextCommand }),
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
    runtimeModuleSource(
      "tend.context.tend-runtime",
      { defineContext, defineContextCommand },
    ),
  ],
])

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

/** Bundles one context entry, or rejects with why it could not be bundled. */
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
  } catch {
    throw new Error("context build failed")
  }
  const output = build.outputs[0]
  if (!build.success || output === undefined) {
    throw new Error("context build failed")
  }
  return output
}

export type ContextSourceFingerprinter = (
  contextDirectory: string,
) => Promise<string>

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
 * `context-build.test.ts` states the blind spot as plainly as it states the
 * saving so neither can be lost quietly.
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

    return async (contextDirectory: string): Promise<string> => {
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

      const stamps: Array<readonly [string, number, number]> = []
      for (const path of sourcePaths) {
        const { mtimeMs, size } = await stat(path)
        stamps.push([relative(contextDirectory, path), mtimeMs, size])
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
      const fingerprint = String(Bun.hash(JSON.stringify(sources)))
      cache.set(contextDirectory, { stamp, fingerprint })
      return fingerprint
    }
  }
