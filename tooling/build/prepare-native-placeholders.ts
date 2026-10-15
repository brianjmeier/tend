import { mkdir, rm, stat, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { preparePatchedWry } from "./prepare-wry-android"

export type PlaceholderKind = "executable" | "json" | "empty" | "html" | "directory"

export type Placeholder = {
  readonly path: string
  readonly kind: PlaceholderKind
}

export type PlaceholderReport = {
  readonly created: ReadonlyArray<string>
  readonly kept: ReadonlyArray<string>
}

export type TauriPlaceholderConfig = {
  readonly build?: { readonly frontendDist?: unknown }
  readonly bundle?: {
    readonly externalBin?: unknown
    readonly resources?: unknown
  }
}

const externalBins = (config: TauriPlaceholderConfig): ReadonlyArray<string> => {
  const bins = config.bundle?.externalBin
  if (bins === undefined) {
    return []
  }
  if (!Array.isArray(bins) || !bins.every((entry) => typeof entry === "string")) {
    throw new Error("tauri.conf.json: bundle.externalBin must be a list of paths.")
  }
  return bins
}

const resourceSources = (config: TauriPlaceholderConfig): ReadonlyArray<string> => {
  const resources = config.bundle?.resources
  if (resources === undefined) {
    return []
  }
  if (Array.isArray(resources)) {
    if (!resources.every((entry) => typeof entry === "string")) {
      throw new Error("tauri.conf.json: bundle.resources entries must be paths.")
    }
    return resources
  }
  if (typeof resources === "object" && resources !== null) {
    return Object.keys(resources)
  }
  throw new Error("tauri.conf.json: bundle.resources must be a list or a map.")
}

const kindOfResource = (path: string): PlaceholderKind => {
  if (path.endsWith("/")) return "directory"
  return path.endsWith(".json") ? "json" : "empty"
}

export const nativePlaceholders = (
  config: TauriPlaceholderConfig,
  targetTriple: string,
  shellDirectory: string,
): ReadonlyArray<Placeholder> => {
  if (!/^[A-Za-z0-9_.-]+$/.test(targetTriple)) {
    throw new Error(`The target triple "${targetTriple}" is not a triple.`)
  }
  const placeholders: Placeholder[] = []
  for (const bin of externalBins(config)) {
    placeholders.push({ path: resolve(shellDirectory, `${bin}-${targetTriple}`), kind: "executable" })
  }
  for (const resource of resourceSources(config)) {
    placeholders.push({ path: resolve(shellDirectory, resource), kind: kindOfResource(resource) })
  }
  const frontendDist = config.build?.frontendDist
  if (typeof frontendDist === "string" && !/^[a-z]+:\/\//.test(frontendDist)) {
    placeholders.push({ path: resolve(shellDirectory, frontendDist, "index.html"), kind: "html" })
  }
  return placeholders
}

const contents: Record<Exclude<PlaceholderKind, "directory">, string> = {
  executable: "#!/bin/sh\nexit 0\n",
  json: "{}\n",
  empty: "",
  html: "<!doctype html><title>Tend placeholder</title>\n",
}

const isDirectory = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

const holdsBytes = async (path: string): Promise<boolean> => {
  try {
    const info = await stat(path)
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

export const preparePlaceholders = async (
  placeholders: ReadonlyArray<Placeholder>,
): Promise<PlaceholderReport> => {
  const created: string[] = []
  const kept: string[] = []
  for (const placeholder of placeholders) {
    if (placeholder.kind === "directory") {
      if (await isDirectory(placeholder.path)) {
        kept.push(placeholder.path)
        continue
      }
      await rm(placeholder.path, { force: true })
      await mkdir(placeholder.path, { recursive: true })
      created.push(placeholder.path)
      continue
    }
    if (await holdsBytes(placeholder.path)) {
      kept.push(placeholder.path)
      continue
    }
    await mkdir(dirname(placeholder.path), { recursive: true })
    const kind: Exclude<PlaceholderKind, "directory"> = placeholder.kind
    await writeFile(placeholder.path, contents[kind], {
      mode: placeholder.kind === "executable" ? 0o755 : 0o644,
    })
    created.push(placeholder.path)
  }
  return { created, kept }
}

export const hostTargetTriple = (): string => {
  const result = Bun.spawnSync({ cmd: ["rustc", "--print", "host-tuple"], stdout: "pipe", stderr: "pipe" })
  const triple = result.exitCode === 0 ? result.stdout.toString().trim() : ""
  if (triple === "") {
    throw new Error("Rust could not determine the native target triple; pass one as the argument.")
  }
  return triple
}

if (import.meta.main) {
  const shellDirectory = resolve(import.meta.dir, "../../native/tend-shell")
  await preparePatchedWry({ repositoryRoot: resolve(shellDirectory, "../..") })
  const config = (await Bun.file(resolve(shellDirectory, "tauri.conf.json")).json()) as TauriPlaceholderConfig
  const triple = process.argv[2] ?? hostTargetTriple()
  const report = await preparePlaceholders(nativePlaceholders(config, triple, shellDirectory))
  for (const path of report.created) {
    console.log(`placeholder ${path}`)
  }
  for (const path of report.kept) {
    console.log(`kept        ${path}`)
  }
}
