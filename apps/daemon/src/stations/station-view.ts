
import { builtinModules } from "node:module"
import { basename, dirname, join, relative, resolve, sep } from "node:path"

import {
  STATION_VIEW_MODULES,
  DAEMON_SDK_SPECIFIERS,
  MAXIMUM_STATION_VIEW_BYTES,
  SHARED_UI_ALIAS,
} from "../../../../packages/protocol/src/station-view-surface"
import { MAXIMUM_DETAIL_LENGTH } from "./condition-narration"
import { buildStationSourceWithInputs } from "./station-build"
import { STATION_ENTRY_FILENAMES } from "./station-discovery"
import { resolveSharedUiModule, sharedUiProbeRootsFor } from "./station-view-resolution"
import {
  buildStationViewStyles,
  buildStationViewStylesFromCandidates,
  stationViewStylesSnippet,
  type ViewSheets,
  withReachedLibrary,
  type StyleCandidateFile,
} from "./station-view-styles"

const viewRuntimeSymbol = (specifier: string) => `tend.view.${specifier}`

const runtimeModuleSource = (
  specifier: string,
  names: readonly string[],
): string =>
  [
    `const runtime = globalThis[globalThis.Symbol.for(${JSON.stringify(
      viewRuntimeSymbol(specifier),
    )})]`,
    `if (runtime === undefined) throw new Error(${JSON.stringify(
      `The Tend view runtime for "${specifier}" is unavailable.`,
    )})`,
    `export default runtime`,
    ...names.map(
      (name) => `export const ${name} = runtime[${JSON.stringify(name)}]`,
    ),
  ].join("\n")

const stationViewModules = new Map(
  Object.entries(STATION_VIEW_MODULES).map(([specifier, names]) => [
    specifier,
    runtimeModuleSource(specifier, names),
  ]),
)

const VIEW_BUILD_FAILURE_PREFIX = "station view build failed: "

const escapePattern = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const specifierAlternation = (specifiers: readonly string[]): RegExp =>
  new RegExp(`^(${specifiers.map(escapePattern).join("|")})$`)

const externalSpecifierPattern = specifierAlternation(
  Object.keys(STATION_VIEW_MODULES),
)

const modulePathKey = (path: string): string =>
  path.replace(/\.(?:ts|tsx|js|jsx)$/, "")

const bareBuiltinSpecifierPattern = specifierAlternation(
  builtinModules.filter((specifier) => !specifier.startsWith("node:")),
)

const daemonSdkSpecifierPattern = specifierAlternation(DAEMON_SDK_SPECIFIERS)

const viewImportChain = (
  viewPath: string,
  importer: string,
  specifier: string,
  parents: ReadonlyMap<string, string>,
  paths: ReadonlyMap<string, string>,
): string => {
  const entry = modulePathKey(viewPath)
  const modules = [modulePathKey(importer)]
  let missingParent = false
  while (modules[0] !== entry) {
    const parent = parents.get(modules[0] ?? "")
    if (parent === undefined) {
      if (basename(paths.get(modules[0] ?? "") ?? "") !== basename(viewPath)) {
        missingParent = true
        modules.unshift(entry)
      }
      break
    }
    modules.unshift(modulePathKey(parent))
  }
  const entryPath = paths.get(modules[0] ?? "") ?? viewPath
  const displayPath = (module: string): string =>
    relative(dirname(entryPath), paths.get(module) ?? module)
      .split(sep)
      .join("/")
  const chain = modules.map(displayPath)
  if (missingParent) chain.splice(1, 0, "...")
  chain.push(specifier)
  return chain.join(" -> ")
}

const shortenViewImportChain = (
  chain: string,
  maximumLength: number,
): string => {
  const hops = chain.split(" -> ")
  const candidates = [
    chain,
    ...(hops.length >= 4
      ? [[hops[0], "...", hops.at(-2), hops.at(-1)].join(" -> ")]
      : []),
    ...(hops.length >= 3 ? [[hops[0], "...", hops.at(-1)].join(" -> ")] : []),
  ]
  return (
    candidates.find((candidate) => candidate.length <= maximumLength) ??
    candidates.at(-1)!
  )
}

const viewWorldFencePlugin = (viewPath: string): Bun.BunPlugin => ({
  name: "tend-station-view-world-fence",
  setup(build) {
    const parents = new Map<string, string>()
    const paths = new Map([[modulePathKey(viewPath), viewPath]])
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      if (importer !== "") {
        paths.set(modulePathKey(importer), importer)
        if (path.startsWith(".")) {
          parents.set(modulePathKey(resolve(dirname(importer), path)), importer)
        }
      }
      return undefined
    })
    const refuse = (specifier: string, importer: string, remedy: string) => {
      const maximumChainLength =
        MAXIMUM_DETAIL_LENGTH -
        VIEW_BUILD_FAILURE_PREFIX.length -
        " -- ".length -
        remedy.length
      const chain = shortenViewImportChain(
        viewImportChain(viewPath, importer, specifier, parents, paths),
        maximumChainLength,
      )
      throw new Error(`${chain} -- ${remedy}`)
    }
    const browserRemedy = (specifier: string): string =>
      `a view renders in the browser, where ${specifier} does not exist; do that work in tend.station.ts and put its result in the draw.`
    build.onResolve({ filter: /^node:/ }, ({ path, importer }) =>
      refuse(path, importer, browserRemedy(path)),
    )
    build.onResolve({ filter: bareBuiltinSpecifierPattern }, ({ path, importer }) =>
      refuse(path, importer, browserRemedy(path)),
    )
    build.onResolve({ filter: daemonSdkSpecifierPattern }, ({ path, importer }) =>
      refuse(
        path,
        importer,
        "the daemon SDK does not reach the browser; a view receives its data through the draw and answers through dispatch.",
      ),
    )
  },
})

export const stationViewBuildPlugin: Bun.BunPlugin = {
  name: "tend-station-view-runtime",
  setup(build) {
    build.onResolve({ filter: externalSpecifierPattern }, ({ path }) => ({
      namespace: "tend-station-view-runtime",
      path,
    }))
    build.onLoad(
      { filter: /.*/, namespace: "tend-station-view-runtime" },
      ({ path }) => ({
        contents: stationViewModules.get(path) ?? "",
        loader: "js",
      }),
    )
  },
}

export const sharedUiResolvePlugin = (
  probeRoots: readonly string[],
): Bun.BunPlugin => ({
  name: "tend-station-view-shared-ui",
  setup(build) {
    build.onResolve(
      { filter: new RegExp(`^${SHARED_UI_ALIAS.replace("/", "\\/")}`) },
      async ({ path }) => ({
        path: await resolveSharedUiModule(path, probeRoots),
      }),
    )
  },
})

type ReachedMetafile = { readonly metafile: { readonly inputs: Readonly<Record<string, unknown>> } }

type CapturedView = {
  readonly plugin: Bun.BunPlugin
  readonly tsconfig: string
  readonly styleCandidates: readonly StyleCandidateFile[]
  readonly namespace: string
  readonly stationInputs: readonly string[]
}

const stationInputsOf = async (stationDirectory: string): Promise<readonly string[]> => {
  for (const name of STATION_ENTRY_FILENAMES) {
    const entryPath = join(stationDirectory, name)
    if (await Bun.file(entryPath).exists()) return (await buildStationSourceWithInputs(entryPath)).inputs
  }
  return []
}

const reachedPathsOf = (inputs: readonly string[], stationDirectory: string, namespace: string | undefined): ReadonlySet<string> => {
  const prefix = namespace === undefined ? undefined : `${namespace}:`
  return new Set(inputs.map((input) => prefix !== undefined && input.startsWith(prefix) ? join(stationDirectory, input.slice(prefix.length)) : resolve(input)))
}

export const buildStationViewModule = async (
  viewPath: string,
  captured?: CapturedView,
  sheets?: ViewSheets,
): Promise<string> => {
  let build: Bun.BuildOutput & ReachedMetafile
  try {
    const config: Bun.BuildConfig & { readonly metafile: true } = {
      metafile: true,
      entrypoints: [viewPath],
      format: "esm",
      packages: "bundle",
      ...(captured === undefined ? {} : { tsconfig: captured.tsconfig }),
      plugins: [
        stationViewBuildPlugin,
        ...(captured === undefined ? [sharedUiResolvePlugin(sharedUiProbeRootsFor(dirname(viewPath)))] : []),
        viewWorldFencePlugin(viewPath),
        ...(captured === undefined ? [] : [captured.plugin]),
      ],
      splitting: false,
      sourcemap: "none",
      target: "browser",
    }
    build = (await Bun.build(config)) as Bun.BuildOutput & ReachedMetafile
  } catch (error) {
    throw new Error(describeViewBuildFailure(error))
  }
  const output = build.outputs[0]
  if (!build.success || output === undefined) {
    throw new Error(describeViewBuildFailure(build.logs))
  }
  const bundledSource = await output.text()
  const stationDirectory = dirname(viewPath)
  let source: string
  try {
    const stationInputs = captured?.stationInputs ?? await stationInputsOf(stationDirectory)
    const reached = reachedPathsOf([...Object.keys(build.metafile.inputs), ...stationInputs], stationDirectory, captured?.namespace)
    const { css, hash } = await (captured === undefined
      ? buildStationViewStyles(stationDirectory, reached, sheets)
      : buildStationViewStylesFromCandidates(await withReachedLibrary(captured.styleCandidates, stationDirectory, reached), sheets))
    source = `${stationViewStylesSnippet(css, hash)}\n${bundledSource}`
  } catch (error) {
    throw new Error(describeViewBuildFailure(error))
  }
  const bytes = new TextEncoder().encode(source).byteLength
  if (bytes > MAXIMUM_STATION_VIEW_BYTES) {
    throw new Error(
      `station view is ${bytes} bytes built, and at most ${MAXIMUM_STATION_VIEW_BYTES} cross the daemon socket`,
    )
  }
  return source
}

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

const failureMessagesOf = (reason: unknown): readonly unknown[] => {
  if (Array.isArray(reason)) return reason
  if (reason instanceof AggregateError && Array.isArray(reason.errors)) {
    return reason.errors
  }
  return reason === undefined || reason === null ? [] : [reason]
}

const describeViewBuildFailure = (reason: unknown): string => {
  const messages = failureMessagesOf(reason)
    .map((message) => messageTextOf(message).trim())
    .filter((message) => message.length > 0)
  return messages.length === 0
    ? "station view build failed"
    : `${VIEW_BUILD_FAILURE_PREFIX}${messages.join("; ")}`
}
