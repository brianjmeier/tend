import type { DaemonRuntime } from "../runtime/daemon-runtime"

import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"

import * as tendSdk from "../../../../packages/tend/src/index"
import * as tendTerminals from "../../../../packages/tend/src/terminals"
import * as tendAgents from "../../../../packages/tend/src/agents"
import * as kitBoardAuthoring from "../../../../packages/kit/src/board-authoring"
import { NOTICE_HEADLINE_MAX, NOTICES_MAX } from "../../../../packages/protocol/src/presentation"
import { BOARD_MAX_OPS_PER_PATCH } from "../../../../packages/boards/src/board-geometry"
import { STATION_CONTROLLER_KIT_SPECIFIER } from "../../../../packages/protocol/src/station-view-surface"
import type { Timers } from "../runtime/timers"
import { withDeadline } from "../runtime/deadline"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-dispatch"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { parseStationSettings, stationSettingsFilename } from "./station-settings"
import { settingsLiteralOf } from "../../../../packages/tend/src/settings"

const TEND_SDK_SYMBOL_KEY = "tend.sdk"
Reflect.set(globalThis, Symbol.for(TEND_SDK_SYMBOL_KEY), tendSdk)
const TEND_TERMINALS_SYMBOL_KEY = "tend.terminals"
Reflect.set(globalThis, Symbol.for(TEND_TERMINALS_SYMBOL_KEY), tendTerminals)
const TEND_AGENTS_SYMBOL_KEY = "tend.agents"
Reflect.set(globalThis, Symbol.for(TEND_AGENTS_SYMBOL_KEY), tendAgents)
const kitController = { ...kitBoardAuthoring, NOTICE_HEADLINE_MAX, NOTICES_MAX, BOARD_MAX_OPS_PER_PATCH }
const TEND_KIT_SYMBOL_KEY = "tend.kit.controller"
Reflect.set(globalThis, Symbol.for(TEND_KIT_SYMBOL_KEY), kitController)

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
  [
    "tend/testing",
    `throw new Error("tend/testing serves your tests — a running station must not import it.")`,
  ],
])

export const settingsModuleSource = (
  text: string | undefined,
  name: string,
): string => {
  if (text === undefined) return "export default {}"
  return `export default ${settingsLiteralOf(parseStationSettings(text, name))}`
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
      build.onResolve({ filter: /^tend(\/.+)?$/ }, ({ path }) =>
        modules.has(path) ? { namespace: "tend-builtin", path } : undefined,
      )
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

const describeFailure = (heading: string, reason: unknown): string => {
  const messages = failureMessagesOf(reason)
    .map((message) => messageTextOf(message).trim())
    .filter((message) => message.length > 0)
  return messages.length === 0 ? heading : `${heading}: ${messages.join("; ")}`
}

const STATION_EVALUATION_TIMEOUT_MS = 30_000
const STATION_EVALUATION_TIMEOUT_MESSAGE =
  "The station did not finish loading within 30 seconds."

export type StationBundle = {
  config: tendSdk.StationConfig
  source: Uint8Array
}

let evaluationCounter = 0
const EVALUATED_FROM = Symbol("evaluatedFrom")
type Evaluated = { readonly [EVALUATED_FROM]?: string }

const framesOf = (reason: unknown): string[] =>
  reason instanceof Error ? (reason.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)).map((line) => line.trim()) : []

const bundleDirectoryOf = (config: tendSdk.StationConfig): string | undefined => {
  const path = (config as Evaluated)[EVALUATED_FROM]
  return path === undefined ? undefined : `${dirname(path)}${sep}`
}

export const stationOwningFailure = (reason: unknown, running: Iterable<tendSdk.StationConfig>): string | null => {
  const top = framesOf(reason)[0]
  if (top === undefined) return null
  for (const config of running) {
    const directory = bundleDirectoryOf(config)
    if (directory !== undefined && top.includes(directory)) return config.id
  }
  return null
}

export const STATION_STACK_FRAMES = 20

const OUTSIDE = "@outside"

/** The failure's first frames as the station's source names them: a frame
 *  in the station's own code reads `<label>/<path>:<line>:<column>`, and one
 *  in a file outside the station's directory reads that file's own path. */
export const stationStackOf = (reason: unknown, config: tendSdk.StationConfig, label: string): string[] => {
  const directory = bundleDirectoryOf(config)
  return framesOf(reason)
    .slice(0, STATION_STACK_FRAMES)
    .map((frame) => directory === undefined ? frame : frame.split(`${directory}${OUTSIDE}`).join("").split(directory).join(`${label}/`))
}

const SOURCE_MAP_COMMENT = "//# sourceMappingURL=data:application/json;base64,"

const stationRelativeSource = (source: string, stationDirectory: string): string => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) return `tend/${source.replace(/^[^:]*:/, "")}`
  const absolute = resolve(source)
  const path = relative(stationDirectory, absolute)
  return path.startsWith(`..${sep}`) || isAbsolute(path) ? `${OUTSIDE}${absolute.split(sep).join("/")}` : path.split(sep).join("/")
}

/** The bundle with its source map inlined: sources named relative to the
 *  station's directory, without their contents, so a stack the bundle
 *  throws names the station's own files and lines and the bundle grows
 *  only by the mappings. */
export const withStationSourceMap = (code: string, map: string, stationDirectory: string): string => {
  const parsed = JSON.parse(map) as { sources?: unknown; names?: unknown; mappings?: unknown }
  if (!Array.isArray(parsed.sources) || typeof parsed.mappings !== "string") return code
  const sources = parsed.sources.map((source) => stationRelativeSource(String(source), stationDirectory))
  const slim = { version: 3, sources, sourcesContent: sources.map(() => null), names: Array.isArray(parsed.names) ? parsed.names : [], mappings: parsed.mappings }
  return `${code.trimEnd()}\n${SOURCE_MAP_COMMENT}${Buffer.from(JSON.stringify(slim)).toString("base64")}\n`
}

export const loadStationBundle = async (options: {
  bundlePath: string
  timers: Timers
}): Promise<tendSdk.StationConfig> => {
  let module: { default?: unknown }
  const timeout = new Error(STATION_EVALUATION_TIMEOUT_MESSAGE)
  const timers = options.timers
  const bundlePath = await realpath(options.bundlePath)
  evaluationCounter += 1
  try {
    module = (await withDeadline(
      import(
        `${pathToFileURL(bundlePath).href}?evaluation=${evaluationCounter}`
      ),
      { ms: STATION_EVALUATION_TIMEOUT_MS, timers, expired: () => { throw timeout } },
    )) as { default?: unknown }
  } catch (error) {
    if (error === timeout) throw timeout
    if (error instanceof tendSdk.SettingsRefusal) throw error
    throw new Error(
      describeFailure("The station's top level failed", error),
    )
  }

  if (module.default === undefined) {
    throw new Error(
      "The station file must default-export a defineStation({...}) value.",
    )
  }
  try {
    const config = tendSdk.defineStation(module.default as tendSdk.StationConfig)
    return Object.freeze({ ...config, [EVALUATED_FROM]: bundlePath })
  } catch (error) {
    throw new Error(
      describeFailure("The station's exported value is invalid", error),
    )
  }
}

type CapturedStationBuild = {
  readonly plugin: Bun.BunPlugin
  readonly tsconfig: string
  readonly settingsSource?: string
}

export const buildStationSourceInProcess = async (
  entryPath: string,
  captured?: CapturedStationBuild,
): Promise<Uint8Array> => (await buildStationSourceWithInputs(entryPath, captured)).source

export const buildStationSourceWithInputs = async (
  entryPath: string,
  captured?: CapturedStationBuild,
): Promise<{ readonly source: Uint8Array; readonly inputs: readonly string[] }> => {
  const settingsSource =
    captured?.settingsSource ?? (await settingsModuleSourceFor(entryPath))
  let build: Bun.BuildOutput & { readonly metafile: { readonly inputs: Readonly<Record<string, unknown>> } }
  try {
    const config: Bun.BuildConfig & { readonly metafile: true } = {
      metafile: true,
      entrypoints: [entryPath],
      format: "esm",
      packages: "bundle",
      plugins: [
        builtinModulePluginFor(settingsSource),
        ...(captured === undefined ? [] : [captured.plugin]),
      ],
      ...(captured === undefined ? {} : { tsconfig: captured.tsconfig }),
      splitting: false,
      sourcemap: "external",
      target: "bun",
      throw: false,
    }
    build = (await Bun.build(config)) as typeof build
  } catch (error) {
    throw new Error(describeFailure("The station could not be built", error))
  }
  const output = build.outputs.find((candidate) => candidate.kind === "entry-point")
  if (!build.success || output === undefined) {
    throw new Error(
      describeFailure("The station could not be built", build.logs),
    )
  }
  const map = build.outputs.find((candidate) => candidate.kind === "sourcemap")
  const code = await output.text()
  const source = new TextEncoder().encode(map === undefined ? code : withStationSourceMap(code, await map.text(), await realpath(dirname(entryPath))))
  return { source, inputs: Object.keys(build.metafile.inputs) }
}

export const evaluateStationSource = async (options: {
  readonly stateDirectory: string
  readonly prefix: string
  readonly source: Uint8Array
  readonly timers: Timers
}): Promise<tendSdk.StationConfig> => {
  const builds = join(options.stateDirectory, "station-builds")
  await mkdir(builds, { recursive: true })
  const directory = await mkdtemp(join(builds, options.prefix))
  try {
    const bundlePath = join(directory, "controller.mjs")
    await writeFile(bundlePath, options.source, { mode: 0o600 })
    return await loadStationBundle({ bundlePath, timers: options.timers })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export const buildStationBundle = async (options: {
  readonly runtime: DaemonRuntime
  entryPath: string
  directoryName: string
  stateDirectory: string
  timers: Timers
  worker?: StationDiscoveryWorker
}): Promise<StationBundle> => {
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

  return {
    config: await evaluateStationSource({ stateDirectory: options.stateDirectory, prefix: `${options.directoryName}-`, source, timers: options.timers }),
    source,
  }
}
