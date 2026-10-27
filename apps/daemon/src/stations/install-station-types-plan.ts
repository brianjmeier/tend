
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

export const repositoryRoot = resolve(import.meta.dir, "../../../..")

export const SERVED_MODULE_ENTRIES: Readonly<Record<string, string>> =
  Object.freeze({
    tend: "packages/tend/src/index.ts",
    "tend/terminals": "packages/tend/src/terminals.ts",
    "tend/agents": "packages/tend/src/agents.ts",
    "tend/settings": "packages/tend/src/settings-values.ts",
    "tend/kit": "packages/kit/src/index.ts",
    "tend/testing": "packages/tend/src/testing.ts",
  })

export type ServedSurface = {
  readonly root: string
  readonly entries: Readonly<Record<string, string>>
}

export const SERVED_SURFACE: ServedSurface = Object.freeze({
  root: repositoryRoot,
  entries: SERVED_MODULE_ENTRIES,
})

export const VENDORED_TYPE_PACKAGES: ReadonlyArray<{
  readonly name: string
  readonly directory: string
}> = Object.freeze([
  { name: "react", directory: "node_modules/@types/react" },
  { name: "react-dom", directory: "node_modules/@types/react-dom" },
  { name: "csstype", directory: "node_modules/csstype" },
  { name: "node", directory: "node_modules/@types/node" },
  { name: "undici-types", directory: "node_modules/undici-types" },
  { name: "bun", directory: "node_modules/bun-types" },
])

export const PACKAGED_STATION_TYPES = "station-types"

export const packagedStationTypesDirectory = (nativeStationsRoot: string): string =>
  join(dirname(nativeStationsRoot), PACKAGED_STATION_TYPES)

export const installedByPath = (configDirectory: string): string =>
  join(configDirectory, "types", ".installed-by")

export const installedStationTypesSentence = (
  configDirectory: string,
): string => `Station types installed at ${join(configDirectory, "types")}.`

const missingRepositoryInputs = (): string[] =>
  [
    ...Object.values(SERVED_MODULE_ENTRIES),
    ...VENDORED_TYPE_PACKAGES.map(({ directory }) => directory),
  ].filter((entry) => !existsSync(join(repositoryRoot, entry)))

export const stationTypesInstallSkipReason = (
  configDirectory: string,
): string | null => {
  const missing = missingRepositoryInputs()
  if (missing.length > 0) {
    return `Station types skipped: the Tend repository environment is missing ${missing.join(", ")}.`
  }
  const stampPath = installedByPath(configDirectory)
  if (
    existsSync(stampPath) &&
    readFileSync(stampPath, "utf8") === TEND_BUILD_ID
  ) {
    return `Station types are already current at ${join(configDirectory, "types")}.`
  }
  return null
}
