import type { Timers } from "../runtime/timers"
import { isBuiltin } from "node:module"
import { CapturedSourceBuildFailure, type StationDiscoveryWorker } from "./station-discovery-worker-protocol"
export { CapturedSourceBuildFailure }
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { basename, join, posix } from "node:path"
import type { StationConfig } from "../../../../packages/tend/src/index"
import { MAXIMUM_STATION_VIEW_BYTES } from "../../../../packages/protocol/src/station-view-surface"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { buildStationSourceInProcess, loadStationBundle, settingsModuleSource } from "./station-build"
import { stationSettingsFilename } from "./station-settings"
import { buildStationViewModule } from "./station-view"
import type { StyleCandidateFile } from "./station-view-styles"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-dispatch"
import { STATION_ENTRY_FILENAMES } from "./station-discovery"
import { decodeCapturedStationSource, type CapturedStationSource } from "./station-source-snapshot"

export type CapturedBuildResult = {
  readonly sourceDigest: string
  readonly controllerSource: string
  readonly view:
    | { readonly status: "absent" }
    | { readonly status: "built"; readonly source: string }
    | { readonly status: "failed"; readonly detail: string }
}

const namespace = "tend-captured-source"
const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".jsonc"]
const codeExtensions = [".tsx", ".jsx", ".mts", ".ts", ".mjs", ".js", ".cts", ".cjs"]
const resolveExtensionless = (path: string, captured: (candidate: string) => boolean): string | "ambiguous" | undefined => {
  for (const stem of [path, `${path}/index`]) {
    const code = codeExtensions.map(extension => stem + extension).filter(captured)
    if (code.length > 1) return "ambiguous"
    if (code.length === 1) return code[0]
    if (captured(stem + ".json")) return stem + ".json"
  }
  return undefined
}
const loaders = new Set<Bun.Loader>(["ts", "tsx", "js", "jsx", "json", "jsonc"])

const capturedResolver = (source: CapturedStationSource, entry: string, target: "bun" | "browser", virtualRoot: string) => {
  const files = new Map(source.files.map(file => [file.path, Buffer.from(file.contents, "base64")]))
  let failure: Error | undefined
  const refuse = (specifier: string, reason: string): never => {
    failure ??= new Error(`The captured source cannot resolve ${JSON.stringify(specifier)}: ${reason}.`)
    throw failure
  }
  const plugin: Bun.BunPlugin = {
    name: "tend-captured-source",
    setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.importer === "" && args.path === virtualRoot + entry) return { namespace, path: entry }
        if (target === "bun" && isBuiltin(args.path)) return { path: args.path, external: true }
        if (!files.has(args.importer) || !(args.path.startsWith("./") || args.path.startsWith("../"))) {
          return refuse(args.path, "only captured relative files and framework modules are available")
        }
        const path = posix.normalize(posix.join(posix.dirname(args.importer), args.path))
        if (path === ".." || path.startsWith("../") || posix.isAbsolute(path)) return refuse(args.path, "the path leaves the captured source")
        if (files.has(path)) return { namespace, path }
        const resolved = posix.extname(path) === "" ? resolveExtensionless(path, candidate => files.has(candidate)) : undefined
        if (resolved === "ambiguous") return refuse(args.path, "the captured path names more than one code module, so it is ambiguous; include its extension")
        if (resolved === undefined) return refuse(args.path, "the file is not in the captured source")
        return { namespace, path: resolved }
      })
      build.onLoad({ filter: /.*/, namespace }, args => {
        const contents = files.get(args.path)
        if (contents === undefined) return refuse(args.path, "the file is not in the captured source")
        if (!extensions.includes(posix.extname(args.path))) return refuse(args.path, "text and asset imports are unsupported")
        if (!loaders.has(args.loader)) return refuse(args.path, `the ${args.loader} loader is unsupported`)
        return { contents, loader: args.loader }
      })
    },
  }
  return { plugin, assertComplete() { if (failure) throw failure } }
}

export const buildCapturedStationSourceInProcess = async (input: CapturedStationSource, ownedWorkDirectory: string): Promise<CapturedBuildResult> => {
  const source = decodeCapturedStationSource(input)
  if (source.files.some(file => /(^|\/)(tsconfig|jsconfig)\.json$/.test(file.path))) {
    throw new Error("The captured source compiler does not accept authored tsconfig.json or jsconfig.json; it uses fixed framework settings.")
  }
  const directory = await mkdtemp(join(ownedWorkDirectory, "captured-compiler-"))
  try {
    await writeFile(join(directory, "package.json"), '{"type":"module"}', { mode: 0o600 })
    await writeFile(join(directory, "tsconfig.json"), '{"compilerOptions":{"jsx":"react-jsx"}}', { mode: 0o600 })
    try { return await compileCaptured(source, directory + "/") }
    catch (error) { throw new CapturedSourceBuildFailure(error instanceof Error ? error.message : String(error)) }
  } finally { await rm(directory, { recursive: true }) }
}

const settingsTextOf = (source: CapturedStationSource): string | undefined => {
  const file = source.files.find((candidate) => candidate.path === stationSettingsFilename)
  return file === undefined ? undefined : Buffer.from(file.contents, "base64").toString("utf8")
}

const compileCaptured = async (source: CapturedStationSource, virtualRoot: string): Promise<CapturedBuildResult> => {
  const tsconfig = virtualRoot + "tsconfig.json"
  const entryName = STATION_ENTRY_FILENAMES.find((name) => source.files.some((file) => file.path === name))
  if (entryName === undefined) throw new Error("The captured source holds no station entry.")
  const controller = capturedResolver(source, entryName, "bun", virtualRoot)
  const settingsSource = settingsModuleSource(settingsTextOf(source), basename(virtualRoot))
  let controllerBytes: Uint8Array
  try { controllerBytes = await buildStationSourceInProcess(virtualRoot + entryName, { plugin: controller.plugin, tsconfig, settingsSource }) }
  finally { controller.assertComplete() }
  let view: CapturedBuildResult["view"] = { status: "absent" }
  if (source.files.some(file => file.path === "tend.view.tsx")) {
    const resolver = capturedResolver(source, "tend.view.tsx", "browser", virtualRoot)
    const styleCandidates: StyleCandidateFile[] = source.files
      .filter(file => /\.(ts|tsx|js|jsx)$/.test(file.path))
      .map(file => ({ path: virtualRoot + file.path, relativePath: file.path, extension: posix.extname(file.path).slice(1), content: Buffer.from(file.contents, "base64").toString("utf8") }))
    try {
      view = { status: "built", source: await buildStationViewModule(virtualRoot + "tend.view.tsx", { plugin: resolver.plugin, tsconfig, styleCandidates }) }
    } catch (error) {
      view = { status: "failed", detail: (error instanceof Error ? error.message : String(error)).slice(0, 4096) }
    } finally { resolver.assertComplete() }
  }
  return { sourceDigest: source.sourceDigest, controllerSource: Buffer.from(controllerBytes).toString("base64"), view }
}

export const buildCapturedStationSource = async (options: { readonly runtime: DaemonRuntime; readonly source: CapturedStationSource; readonly worker?: StationDiscoveryWorker }): Promise<CapturedBuildResult> => {
  const answer = await (options.worker ?? invokeStationDiscoveryWorker)({ kind: "build-captured", source: options.source }, { runtime: options.runtime })
  const invalid = (): never => { throw new Error("The captured build worker returned an invalid result.") }
  if (!answer || typeof answer !== "object" || !("sourceDigest" in answer) || answer.sourceDigest !== options.source.sourceDigest || !("controllerSource" in answer) || typeof answer.controllerSource !== "string" || !("view" in answer) || !answer.view || typeof answer.view !== "object" || !("status" in answer.view)) return invalid()
  if (Buffer.from(answer.controllerSource, "base64").toString("base64") !== answer.controllerSource) return invalid()
  const raw = answer.view
  let view: CapturedBuildResult["view"]
  if (raw.status === "absent") view = { status: "absent" }
  else if (raw.status === "built" && "source" in raw && typeof raw.source === "string" && Buffer.byteLength(raw.source) <= MAXIMUM_STATION_VIEW_BYTES) view = { status: "built", source: raw.source }
  else if (raw.status === "failed" && "detail" in raw && typeof raw.detail === "string" && raw.detail.length <= 4096) view = { status: "failed", detail: raw.detail }
  else return invalid()
  return Object.freeze({ sourceDigest: answer.sourceDigest, controllerSource: answer.controllerSource, view: Object.freeze(view) })
}

export const prepareCapturedStationSource = async (options: { readonly timers: Timers; readonly runtime: DaemonRuntime; readonly source: CapturedStationSource; readonly stateDirectory: string; readonly worker?: StationDiscoveryWorker }): Promise<CapturedBuildResult & { readonly config: StationConfig }> => {
  const built = await buildCapturedStationSource(options)
  const root = join(options.stateDirectory, "station-builds")
  await mkdir(root, { recursive: true })
  const directory = await mkdtemp(join(root, "captured-"))
  try {
    const bundlePath = join(directory, "controller.mjs")
    await writeFile(bundlePath, Buffer.from(built.controllerSource, "base64"), { mode: 0o600 })
    const config = await loadStationBundle({ bundlePath, timers: options.timers })
    return { ...built, config }
  } finally { await rm(directory, { recursive: true }) }
}
