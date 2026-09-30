import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join, posix, resolve, sep } from "node:path"

export type StationSourceBundle = {
  readonly version: 1
  readonly files: readonly {
    readonly path: string
    readonly utf8: string
  }[]
  readonly initialCopies: readonly {
    readonly sourcePrefix: string
    readonly destination: {
      readonly root: "stations" | "examples"
      readonly path: string
    }
  }[]
  readonly configuration: {
    readonly path: string
    readonly slots: readonly {
      readonly placeholder: string
      readonly value: "examplesRoot" | "draftsRoot"
    }[]
  }
  readonly preparation: {
    readonly script: string
  }
}

const stationFiles = {
  "station-builder": [
    "README.md", "builder.ts", "compile.ts", "configuration.ts", "guidance.ts",
    "prepare-source.test.ts", "prepare-source.ts", "publications.test.ts",
    "publications.ts", "templates.ts", "tend.station.test.ts", "tend.station.ts",
    "tend.view.test.tsx", "tend.view.tsx", "test-dom.ts", "types.ts",
  ],
  shells: [
    "README.md", "tend.station.test.ts", "tend.station.ts", "tend.view.test.tsx",
    "tend.view.tsx", "test-dom.ts",
  ],
  "pr-babysitters": [
    "README.md", "command.ts", "display-name.ts", "github-data.ts", "github.test.ts",
    "github.ts", "tend.station.test.ts", "tend.station.ts", "tend.view.test.tsx",
    "tend.view.tsx", "test-dom.ts", "types.ts",
  ],
} as const

export const stationSourceDerivations = [
  { path: "station-builder/ui/session-rows.tsx", source: "examples/ui/session-rows.tsx" },
  { path: "shells/ui/session-rows.tsx", source: "examples/ui/session-rows.tsx" },
  { path: "pr-babysitters/ui/pull-request-stack.tsx", source: "examples/ui/pull-request-stack.tsx" },
  { path: "pr-babysitters/ui/session-rows.tsx", source: "examples/ui/session-rows.tsx" },
] as const

export const stationSourceRewrites = [
  {
    path: "station-builder/tend.view.tsx",
    quotedSpecifier: '"@ui/session-rows"',
    replacement: '"./ui/session-rows"',
  },
  {
    path: "shells/tend.view.tsx",
    quotedSpecifier: '"@ui/session-rows"',
    replacement: '"./ui/session-rows"',
  },
  {
    path: "pr-babysitters/tend.view.tsx",
    quotedSpecifier: '"@ui/pull-request-stack"',
    replacement: '"./ui/pull-request-stack"',
  },
] as const

export const NATIVE_STATIONS = ["workers"] as const

const NATIVE_STATION_SOURCES = {
  workers: "examples/stations/brian/stations/workers",
} as const

const NATIVE_STATION_SETTINGS = {
  workers: { machine: "local", repositories: [] },
} as const

/* The writer copies every shipped file, then rewrites settings.json: the
   source tree's is the example's values, never a fresh install's. */
const isShipped = (path: string): boolean => {
  const name = basename(path)
  return !path.split(sep).includes("node_modules") && name !== ".DS_Store" &&
    name !== "test-dom.ts" &&
    !name.endsWith(".test.ts") && !name.endsWith(".test.tsx")
}

export const stationSourceInventory = [
  "README.md",
  ...Object.entries(stationFiles).flatMap(([directory, files]) =>
    files.map((file) => `${directory}/${file}`),
  ),
  "guidance/README.md",
  "guidance/authoring.ts",
  "guidance/guidance.test.ts",
  "guidance/pairing.ts",
  "guidance/workflow.ts",
  ...stationSourceDerivations.map((entry) => entry.path),
].sort()

const safeRelativePath = (path: string): boolean =>
  path.length > 0 && path === posix.normalize(path) && !path.startsWith("/") &&
  path !== ".." && !path.startsWith("../") && !path.includes("\\")

const decodeUtf8 = (bytes: Uint8Array, path: string): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new Error(`Station source ${path} is not valid UTF-8.`)
  }
}

export const buildStationSourceBundle = async (
  projectRoot: string,
): Promise<Uint8Array> => {
  const files = await Promise.all(stationSourceInventory.map(async (path) => {
    if (!safeRelativePath(path)) throw new Error(`Unsafe station source path: ${path}`)
    const derivation = stationSourceDerivations.find((entry) => entry.path === path)
    const source = derivation === undefined
      ? path.startsWith("guidance/")
        ? join(projectRoot, "examples", path)
        : join(projectRoot, "examples", "stations", path)
      : join(projectRoot, derivation.source)
    let utf8 = decodeUtf8(await readFile(source), path)
    const rewrite = stationSourceRewrites.find((entry) => entry.path === path)
    if (rewrite !== undefined) {
      if (utf8.split(rewrite.quotedSpecifier).length !== 2) {
        throw new Error(`Station source ${path} does not contain exactly one ${rewrite.quotedSpecifier} import.`)
      }
      utf8 = utf8.replace(rewrite.quotedSpecifier, rewrite.replacement)
    }
    return { path, utf8 }
  }))

  const bundle: StationSourceBundle = {
    version: 1,
    files,
    initialCopies: [
      { sourcePrefix: "station-builder", destination: { root: "stations", path: "station-builder" } },
      { sourcePrefix: "pr-babysitters", destination: { root: "examples", path: "pr-babysitters" } },
      { sourcePrefix: "shells", destination: { root: "examples", path: "shells" } },
    ],
    configuration: {
      path: "station-builder/configuration.ts",
      slots: [
        { placeholder: "__TEND_INSTALLED_DRAFTS_ROOT__", value: "draftsRoot" },
        { placeholder: "__TEND_INSTALLED_TEMPLATES_ROOT__", value: "examplesRoot" },
      ],
    },
    preparation: { script: "station-builder/prepare-source.ts" },
  }
  return new TextEncoder().encode(`${JSON.stringify(bundle)}\n`)
}

const writeShippedSettings = async (
  stationDirectory: string,
  settings: Record<string, unknown>,
): Promise<void> => {
  await writeFile(join(stationDirectory, "settings.json"), `${JSON.stringify(settings, null, 2)}\n`)
}

export const writeStationSourceBundle = async (
  projectRoot: string,
  directory = resolve(projectRoot, "native/tend-shell/binaries/tend-station-sources"),
): Promise<void> => {
  const bytes = await buildStationSourceBundle(projectRoot)
  const bundle = JSON.parse(new TextDecoder().decode(bytes)) as StationSourceBundle
  await rm(directory, { recursive: true, force: true })
  await mkdir(directory, { recursive: true })
  await Promise.all(bundle.files.map(async (file) => {
    const destination = join(directory, file.path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, file.utf8)
  }))
  await mkdir(join(directory, "native"), { recursive: true })
  await Promise.all(NATIVE_STATIONS.map(async (name) => {
    const source = join(projectRoot, NATIVE_STATION_SOURCES[name])
    const destination = join(directory, "native", name)
    await cp(source, destination, { recursive: true, dereference: true, filter: isShipped })
    await writeShippedSettings(destination, NATIVE_STATION_SETTINGS[name])
  }))
  await writeFile(join(directory, "manifest.json"), bytes)
}
