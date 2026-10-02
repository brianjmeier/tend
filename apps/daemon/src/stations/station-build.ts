import type { DaemonRuntime } from "../runtime/daemon-runtime"
/**
 * How a station directory's source becomes a running module (§6).
 *
 * A station is bundled, not resolved: `tend` (and `tend/terminals`, when it
 * ships) are not packages on disk — the plugin below synthesizes each one as
 * re-exports off a `globalThis` symbol the daemon set to its own module
 * namespace. The bundle therefore shares the daemon's actual SDK — one
 * `defineStation`, one `local`, the same function identities — whether the
 * daemon runs from source or as the compiled sidecar binary. No install
 * step exists; the import works because the daemon is standing there.
 * (Salvaged from the archive's station-module.ts, trimmed: the archive also
 * injected `effect` into the authoring surface, and the plan ended that —
 * authors write plain async TypeScript.)
 *
 * Anything else a station imports resolves as Bun resolves: relative files
 * bundle in, and a `node_modules` the author placed in their directory is
 * theirs to use. An import that resolves nowhere fails the build with Bun's
 * own sentence naming the file and the specifier.
 *
 * Failing to *build* and failing to *run the top level* are different jobs
 * for whoever has to fix it, so the two errors wear different headings.
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

import { messageOf } from "../../../../packages/protocol/src/errors"
import * as tendSdk from "../../../../packages/tend/src/index"
import * as tendTerminals from "../../../../packages/tend/src/terminals"
import * as tendAgents from "../../../../packages/tend/src/agents"
import * as kitBoardAuthoring from "../../../../packages/kit/src/board-authoring"
import { NOTICE_HEADLINE_MAX, NOTICES_MAX } from "../../../../packages/protocol/src/presentation"
import { STATION_CONTROLLER_KIT_SPECIFIER } from "../../../../packages/protocol/src/station-view-surface"
import { realTimers, type Timers } from "../runtime/timers"
import { withDeadline } from "../runtime/deadline"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-dispatch"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { stationSettingsFilename } from "./station-settings"

const TEND_SDK_SYMBOL_KEY = "tend.sdk"
Reflect.set(globalThis, Symbol.for(TEND_SDK_SYMBOL_KEY), tendSdk)
const TEND_TERMINALS_SYMBOL_KEY = "tend.terminals"
Reflect.set(globalThis, Symbol.for(TEND_TERMINALS_SYMBOL_KEY), tendTerminals)
const TEND_AGENTS_SYMBOL_KEY = "tend.agents"
Reflect.set(globalThis, Symbol.for(TEND_AGENTS_SYMBOL_KEY), tendAgents)
/* The kit's controller half (ST-08): board authoring and the notice bounds a
   presenter keeps to, the same values a view gets from the whole kit. A view
   piece is not here, so naming one from a controller fails the build with
   Bun's sentence naming it. */
const kitController = { ...kitBoardAuthoring, NOTICE_HEADLINE_MAX, NOTICES_MAX }
const TEND_KIT_SYMBOL_KEY = "tend.kit.controller"
Reflect.set(globalThis, Symbol.for(TEND_KIT_SYMBOL_KEY), kitController)

/**
 * A module of re-exports read off the daemon's own namespace — the names a
 * station may import ARE the names the module exports, one list read twice.
 */
const runtimeModuleSource = (
  symbolKey: string,
  runtime: Readonly<Record<string, unknown>>,
): string =>
  [
    `const runtime = globalThis[Symbol.for(${JSON.stringify(symbolKey)})]`,
    `if (runtime === undefined) throw new Error("The Tend runtime is unavailable.")`,
    ...Object.keys(runtime)
      .filter((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))
      .map((name) => `export const ${name} = runtime[${JSON.stringify(name)}]`),
  ].join("\n")

const builtinModules = new Map([
  ["tend", runtimeModuleSource(TEND_SDK_SYMBOL_KEY, tendSdk)],
  [
    "tend/terminals",
    runtimeModuleSource(TEND_TERMINALS_SYMBOL_KEY, tendTerminals),
  ],
  ["tend/agents", runtimeModuleSource(TEND_AGENTS_SYMBOL_KEY, tendAgents)],
  [
    STATION_CONTROLLER_KIT_SPECIFIER,
    runtimeModuleSource(TEND_KIT_SYMBOL_KEY, kitController),
  ],
  /* Claimed so discovery's externalization and this build agree on the
     SDK's doors — and refused at load, so a station that imports its own
     test kit hears why at activation instead of shipping it. */
  [
    "tend/testing",
    `throw new Error("tend/testing serves your tests — a running station must not import it.")`,
  ],
])

/** The `tend/settings` module a build injects: the station's settings.json
 *  parsed, or `{}` when there is none. A file that does not parse refuses the
 *  build with the sentence evaluation refuses the same file with. */
export const settingsModuleSource = (
  text: string | undefined,
  name: string,
): string => {
  if (text === undefined) return "export default {}"
  try {
    return `export default ${JSON.stringify(JSON.parse(text))}`
  } catch (error) {
    throw new Error(
      `The settings file of "${name}" is not valid JSON: ${messageOf(error)}.`,
    )
  }
}

const settingsModuleSourceFor = async (entryPath: string): Promise<string> => {
  const directory = dirname(entryPath)
  let text: string | undefined
  try {
    text = await readFile(join(directory, stationSettingsFilename), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  return settingsModuleSource(text, basename(directory))
}

const builtinModulePluginFor = (settingsSource: string): Bun.BunPlugin => {
  const modules = new Map(builtinModules)
  modules.set("tend/settings", settingsSource)
  return {
    name: "tend-builtin-modules",
    setup(build) {
      /* Claim only the specifiers the table actually holds — an unknown
         `tend/...` import falls through to ordinary resolution and fails
         with Bun's own sentence naming it. */
      build.onResolve({ filter: /^tend(\/.+)?$/ }, ({ path }) =>
        modules.has(path) ? { namespace: "tend-builtin", path } : undefined,
      )
      /* The one served module installed as REAL source (tend/testing) could
         otherwise be reached around the fence by its installed path — the
         refusal covers the file, not just the name. */
      build.onResolve(
        { filter: /types\/modules\/packages\/tend\/src\/testing(\.ts)?$/ },
        () => ({ namespace: "tend-builtin", path: "tend/testing" }),
      )
      build.onLoad({ filter: /.*/, namespace: "tend-builtin" }, ({ path }) => ({
        contents: modules.get(path) ?? "",
        loader: "js",
      }))
    },
  }
}

const messageTextOf = (value: unknown): string => {
  if (typeof value === "string") return value
  if (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  ) {
    return (value as { message: string }).message
  }
  return String(value)
}

const failureMessagesOf = (reason: unknown): readonly unknown[] => {
  if (Array.isArray(reason)) return reason
  if (reason instanceof AggregateError && Array.isArray(reason.errors)) {
    return reason.errors
  }
  return reason === undefined || reason === null ? [] : [reason]
}

/** One sentence out of whatever was thrown, under a heading naming the step. */
const describeFailure = (heading: string, reason: unknown): string => {
  const messages = failureMessagesOf(reason)
    .map((message) => messageTextOf(message).trim())
    .filter((message) => message.length > 0)
  return messages.length === 0 ? heading : `${heading}: ${messages.join("; ")}`
}

const STATION_EVALUATION_TIMEOUT_MS = 30_000
const STATION_EVALUATION_TIMEOUT_MESSAGE =
  "The station did not finish loading within 30 seconds."

/**
 * Build one station entry into the state directory and evaluate it. Fresh
 * evaluation — an activation means the top level runs — is owed to
 * `loadStationBundle`'s per-evaluation import URL; the counter-named build
 * file only keeps concurrent builds off each other's paths. The same bytes
 * remain available to hosting only after that evaluation accepts them.
 */
export type StationBundle = {
  /** The validated value the bundle's top level exported. */
  config: tendSdk.StationConfig
  /** The exact controller source that activation evaluated. */
  source: Uint8Array
}

let evaluationCounter = 0

/**
 * Evaluate one already-built controller bundle without rebuilding it. The
 * import URL is uniqued per evaluation for the same reason builds get a
 * fresh file: a pin lives at a stable path, and the module cache would
 * otherwise hand back the code from before that path was rewritten.
 */
export const loadStationBundle = async (options: {
  bundlePath: string
  /** Hosting's real clock; tests inject the same narrow timer seam loops use. */
  timers?: Timers
}): Promise<tendSdk.StationConfig> => {
  let module: { default?: unknown }
  const timeout = new Error(STATION_EVALUATION_TIMEOUT_MESSAGE)
  const timers = options.timers ?? realTimers
  evaluationCounter += 1
  try {
    module = (await withDeadline(
      import(
        `${pathToFileURL(options.bundlePath).href}?evaluation=${evaluationCounter}`
      ),
      { ms: STATION_EVALUATION_TIMEOUT_MS, timers, expired: () => { throw timeout } },
    )) as { default?: unknown }
  } catch (error) {
    if (error === timeout) throw timeout
    throw new Error(
      describeFailure("The station's top level failed", error),
    )
  }

  if (module.default === undefined) {
    throw new Error(
      "The station file must default-export a defineStation({...}) value.",
    )
  }
  /* Re-validating through defineStation itself: the same gate the author's
     own call went through, applied to whatever was actually exported. */
  try {
    return tendSdk.defineStation(module.default as tendSdk.StationConfig)
  } catch (error) {
    throw new Error(
      describeFailure("The station's exported value is invalid", error),
    )
  }
}

/** Build one station entry to bytes — no file, no evaluation. This is the
 *  half that runs in the disposable worker: Bun's build graph retains
 *  native memory after every call, and process lifetime is the only
 *  reliable release boundary (the same law that moved discovery out of
 *  the daemon). The bytes come back; the daemon writes and evaluates them
 *  against its own SDK namespace. */
export const buildStationSourceInProcess = async (
  entryPath: string,
  captured?: {
    readonly plugin: Bun.BunPlugin
    readonly tsconfig: string
    readonly settingsSource?: string
  },
): Promise<Uint8Array> => {
  const settingsSource =
    captured?.settingsSource ?? (await settingsModuleSourceFor(entryPath))
  let build: Bun.BuildOutput
  try {
    build = await Bun.build({
      entrypoints: [entryPath],
      format: "esm",
      packages: "bundle",
      plugins: [
        builtinModulePluginFor(settingsSource),
        ...(captured === undefined ? [] : [captured.plugin]),
      ],
      ...(captured === undefined ? {} : { tsconfig: captured.tsconfig }),
      splitting: false,
      sourcemap: "none",
      target: "bun",
      throw: false,
    })
  } catch (error) {
    throw new Error(describeFailure("The station could not be built", error))
  }
  const output = build.outputs[0]
  if (!build.success || output === undefined) {
    throw new Error(
      describeFailure("The station could not be built", build.logs),
    )
  }
  return new Uint8Array(await output.arrayBuffer())
}

/** Build one station entry in the disposable worker, then evaluate it
 *  here — evaluation stays in the daemon on purpose: the bundle's
 *  `defineStation` must BE the daemon's (one SDK, one function identity,
 *  via the globalThis symbol registry both sides share), and an
 *  activation means the top level runs where the activation lives. */
export const buildStationBundle = async (options: {
  readonly runtime: DaemonRuntime
  entryPath: string
  directoryName: string
  stateDirectory: string
  /** Hosting's real clock; tests inject the same narrow timer seam loops use. */
  timers?: Timers
  /** Who compiles the entry: the disposable Bun child unless one is handed in. */
  worker?: StationDiscoveryWorker
}): Promise<StationBundle> => {
  const buildsDirectory = join(options.stateDirectory, "station-builds")
  await mkdir(buildsDirectory, { recursive: true })

  const answer = await (options.worker ?? invokeStationDiscoveryWorker)({
    kind: "build",
    entryPath: options.entryPath,
  }, { runtime: options.runtime })
  if (
    typeof answer !== "object" ||
    answer === null ||
    !("source" in answer) ||
    typeof (answer as { source: unknown }).source !== "string"
  ) {
    throw new Error("The station could not be built.")
  }
  const source = new Uint8Array(
    Buffer.from((answer as { source: string }).source, "base64"),
  )

  /* Each bundle evaluates from a directory of its own. Bun's resolver keeps
     a per-directory entry cache that an async write does not refresh: once
     a bundle has been evaluated and removed from a shared directory, the next
     bundle written there can be refused as "Cannot find module" while the
     file plainly exists. A fresh directory has never been listed, so the
     resolver reads it for real. (The captured-source path does the same.) */
  const bundleDirectory = await mkdtemp(
    join(buildsDirectory, `${options.directoryName}-`),
  )
  const bundlePath = join(bundleDirectory, "controller.mjs")
  await writeFile(bundlePath, source)

  try {
    return {
      config: await loadStationBundle({
        bundlePath,
        timers: options.timers,
      }),
      source,
    }
  } finally {
    /* The module is in memory now; the directory has done its one job.
       `force` already accepts "already gone"; other failures may speak. */
    await rm(bundleDirectory, { recursive: true, force: true })
  }
}
