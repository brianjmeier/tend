import { cpSync, copyFileSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

import { installedByPath } from "./install-station-types-plan"

export type StationTypesFs = {
  readonly readText: (path: string) => string | undefined
  readonly copyDirectory: (from: string, to: string) => void
  readonly copyFile: (from: string, to: string) => void
  readonly rename: (from: string, to: string) => void
  readonly remove: (path: string) => void
}

export const nodeStationTypesFs: StationTypesFs = {
  readText: (path) => existsSync(path) ? readFileSync(path, "utf8") : undefined,
  copyDirectory: (from, to) => cpSync(from, to, { recursive: true, dereference: true }),
  copyFile: (from, to) => copyFileSync(from, to),
  rename: (from, to) => renameSync(from, to),
  remove: (path) => rmSync(path, { recursive: true, force: true }),
}

export const installPackagedStationTypes = ({ fs, packaged, configDirectory, build }: {
  readonly fs: StationTypesFs
  readonly packaged: string
  readonly configDirectory: string
  readonly build: string
}): string => {
  const types = join(configDirectory, "types")
  if (fs.readText(installedByPath(configDirectory)) === build) {
    return `Station types are already current at ${types}.`
  }
  const carried = fs.readText(join(packaged, "types", ".installed-by"))
  if (carried !== build) {
    return `Station types were not installed: the app bundle carries them for ${carried ?? "no build"}, not ${build}.`
  }
  const staging = `${types}.installing`
  fs.remove(staging)
  fs.copyDirectory(join(packaged, "types"), staging)
  fs.copyFile(join(packaged, "tsconfig.json"), join(configDirectory, "tsconfig.json"))
  fs.remove(types)
  fs.rename(staging, types)
  return `Station types installed at ${types} for ${build}.`
}
