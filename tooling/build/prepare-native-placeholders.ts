/** Stand-ins for the sidecar artifacts the native shell's build script asks
 * for. `native/tend-shell/build.rs` runs tauri-build, which refuses to
 * configure the crate unless every `bundle.externalBin` entry (suffixed with
 * the host triple), every `bundle.resources` entry and the `frontendDist`
 * directory in `tauri.conf.json` exist on disk — so a `cargo check` or
 * `cargo test` on a clean checkout fails before it compiles a line. The real
 * artifacts come from `bun run build:sidecar` (Bun, the mobile web build, a
 * minute or more); a test job that never launches the shell only needs the
 * paths to exist. This writes the smallest file that satisfies each, reads
 * the set from the config rather than naming it twice, and never replaces a
 * real artifact: a path that already holds bytes is left alone.
 *
 *   bun run prepare:native-placeholders            # the host's triple
 *   bun run prepare:native-placeholders <triple>   # another
 */
import { mkdir, stat, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

export type PlaceholderKind = "executable" | "json" | "empty" | "html"

export type Placeholder = {
  readonly path: string
  readonly kind: PlaceholderKind
}

export type PlaceholderReport = {
  readonly created: ReadonlyArray<string>
  readonly kept: ReadonlyArray<string>
}

/** The parts of `tauri.conf.json` the build script resolves against disk. */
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

/** Resources are a list of source paths or a map from source path to bundle
 * path; only the source side exists in the checkout. */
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

const kindOfResource = (path: string): PlaceholderKind =>
  path.endsWith(".json") ? "json" : "empty"

/** Every path the build script requires, resolved from the crate directory
 * (where `tauri.conf.json` lives, and what its relative paths are against). */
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

const contents: Record<PlaceholderKind, string> = {
  executable: "#!/bin/sh\nexit 0\n",
  json: "{}\n",
  empty: "",
  html: "<!doctype html><title>Tend placeholder</title>\n",
}

const holdsBytes = async (path: string): Promise<boolean> => {
  try {
    const info = await stat(path)
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

/** Writes the placeholders that are missing or empty; a path that already
 * holds bytes is a real artifact (or somebody's own stand-in) and is kept. */
export const preparePlaceholders = async (
  placeholders: ReadonlyArray<Placeholder>,
): Promise<PlaceholderReport> => {
  const created: string[] = []
  const kept: string[] = []
  for (const placeholder of placeholders) {
    if (await holdsBytes(placeholder.path)) {
      kept.push(placeholder.path)
      continue
    }
    await mkdir(dirname(placeholder.path), { recursive: true })
    await writeFile(placeholder.path, contents[placeholder.kind], {
      mode: placeholder.kind === "executable" ? 0o755 : 0o644,
    })
    created.push(placeholder.path)
  }
  return { created, kept }
}

/** The host triple as `build-sidecar.ts` finds it, from rustc. */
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
