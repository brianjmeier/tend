#!/usr/bin/env bun
/**
 * Moves a setup and the installed app that reads it from `contexts/` to
 * `stations/` (REL-09, ST-32), and back.
 *
 *   preflight --config <dir> --app-state <dir> --setup <checkout>
 *   cutover   --config <dir> --app-state <dir> --setup <checkout> --backup <new dir>
 *   rollback  --backup <dir>
 *   verify    --backup <dir>
 *
 * `--config` is the editor-facing directory that holds the `contexts` link
 * (`~/.config/tend`), `--app-state` the shell's data directory (settings.json,
 * the remote ownership ledger, station loads), `--setup` the ai-sharing
 * checkout. Every path is named by the operator; nothing here has a default.
 * The setup change is committed, never pushed. Run with Tend quit.
 */

import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import {
  chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync,
  readlinkSync, realpathSync, renameSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs"
import { isAbsolute, join, relative } from "node:path"

export const SETUP_TEND = "brian-setup/tend"
export const OLD_SOURCE = `${SETUP_TEND}/contexts`
export const NEW_SOURCE = `${SETUP_TEND}/stations`
const REFERENCE_SCOPES = [SETUP_TEND, "brian-setup/scripts/bootstrap-machine.sh", "brian-setup/pi/tests"]
const SETTINGS = "settings.json"
const OWNERSHIP = "remote-station-ownership-v1.json"
const LOADS = "station-loads"
export const ARCHIVED_LOADS = "station-loads.before-stations-cutover"
const TSCONFIG = "tsconfig.json"
const MANIFEST = "manifest.json"
const COMMIT_MESSAGE = "refactor(tend): the setup's stations live in stations/, not contexts/"
const ROLLBACK_MESSAGE = "revert(tend): the setup's stations go back to contexts/"

export type Roots = { readonly config: string; readonly appState: string; readonly setup: string }
export type DaemonProbe = (appState: string) => Promise<boolean>
type Step = "backup" | "loads" | "setup" | "config" | "app-state"
type SavedFile = { readonly name: string; readonly path: string; readonly sha256: string; readonly mode: number }
type OwnershipMove = { readonly stationId: string; readonly machineId: string; readonly confirmed: boolean; readonly from: string; readonly to: string }
type StaleLoad = { readonly record: string; readonly root: string; readonly phase: string }

export type Plan = {
  readonly roots: Roots
  readonly setupHead: string
  readonly stations: readonly string[]
  readonly linkTarget: string
  readonly settingsKey: "contextsDirectory" | "stationsDirectory"
  readonly ownership: readonly OwnershipMove[]
  readonly staleLoads: readonly StaleLoad[]
  readonly referenceFiles: readonly string[]
  readonly hasTsconfigChange: boolean
}

export type Manifest = Plan & {
  readonly version: 1
  readonly saved: readonly SavedFile[]
  readonly steps: readonly Step[]
  readonly commit: string | null
  readonly status: "started" | "complete" | "rolled-back"
}

const refuse = (reason: string): never => { throw new Error(reason) }
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const isPresent = (path: string) => { try { lstatSync(path); return true } catch { return false } }
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>

const git = (setup: string, args: readonly string[]): string => {
  const result = spawnSync("git", ["-C", setup, ...args], { encoding: "utf8" })
  if (result.status !== 0) refuse(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`)
  return result.stdout
}

const writeAtomically = (path: string, bytes: string | Uint8Array, mode: number) => {
  const temporary = `${path}.stations-cutover.tmp`
  writeFileSync(temporary, bytes, { mode })
  chmodSync(temporary, mode)
  renameSync(temporary, path)
}

/** Path references to the old source directory in setup text: `contexts/x`,
 *  `…/contexts`, a `"contexts"` path segment, the daemon's old flag. Words
 *  that merely mention contexts are left alone. */
export const rewriteReferences = (text: string): string => text
  .replace(/(?<![A-Za-z0-9_-])contexts\//g, "stations/")
  .replace(/\/contexts(?![A-Za-z0-9_.-])/g, "/stations")
  .replace(/"contexts"/g, "\"stations\"")
  .replace(/--contexts-directory/g, "--stations-directory")
  .replace(/-- contexts`/g, "-- stations`")
  .replace(/Installing Tend contexts from/g, "Installing Tend stations from")

const moveOwnershipPath = (path: string, config: string): string => {
  const prefix = `${join(config, "contexts")}/`
  return path.startsWith(prefix) ? `${join(config, "stations")}/${path.slice(prefix.length)}` : path
}

const loadPhase = (journal: string): string => {
  const progress = readdirSync(journal).find((name) => name.startsWith("progress-"))
  if (progress === undefined) return "admitted, never progressed"
  const phase = readJson(join(journal, progress)).phase
  return typeof phase === "string" ? phase : "unknown"
}

const staleLoadsOf = (appState: string, newRoot: string): StaleLoad[] => {
  const loads = join(appState, LOADS)
  if (!existsSync(loads)) return []
  return readdirSync(loads).sort().flatMap((record) => {
    const journal = join(loads, record, "journal")
    const admission = existsSync(journal) ? readdirSync(journal).find((name) => name.startsWith("admission-")) : undefined
    if (admission === undefined) return []
    const authority = readJson(join(journal, admission)).authority as { destinationRoot?: { directory?: unknown } } | undefined
    const root = authority?.destinationRoot?.directory
    if (typeof root !== "string") return refuse(`The station load ${record} has no destination root.`)
    if (root === newRoot) return []
    return [{ record, root, phase: loadPhase(journal) }]
  })
}

const referenceFilesOf = (setup: string): string[] => git(setup, ["ls-files", "-z", "--", ...REFERENCE_SCOPES])
  .split("\0")
  .filter((path) => path.length > 0 && !path.startsWith(`${OLD_SOURCE}/`))
  .filter((path) => {
    const bytes = readFileSync(join(setup, path))
    if (bytes.includes(0)) return false
    const text = bytes.toString("utf8")
    return rewriteReferences(text) !== text
  })

export const daemonAnswers: DaemonProbe = async (appState) => {
  try {
    const response = await fetch("http://tend.local/v1/health", {
      unix: join(appState, "tend.sock"), signal: AbortSignal.timeout(1_500),
    } as RequestInit & { unix: string })
    return response.ok
  } catch {
    return false
  }
}

/** Every check the cutover rests on, mutating nothing. */
export const preflight = async (roots: Roots, probe: DaemonProbe): Promise<Plan> => {
  for (const [flag, path] of [["--config", roots.config], ["--app-state", roots.appState], ["--setup", roots.setup]] as const) {
    if (!isAbsolute(path) || !statSync(path, { throwIfNoEntry: false })?.isDirectory()) refuse(`${flag} must name an existing absolute directory.`)
  }
  if (await probe(roots.appState)) refuse("A Tend daemon answers on this app state. Quit Tend first.")

  const setup = realpathSync(roots.setup)
  if (git(setup, ["rev-parse", "--show-toplevel"]).trim() !== setup) refuse("--setup must name the top of a git checkout.")
  const oldSource = join(setup, OLD_SOURCE)
  if (!statSync(oldSource, { throwIfNoEntry: false })?.isDirectory()) refuse(`The setup has no ${OLD_SOURCE} directory.`)
  if (isPresent(join(setup, NEW_SOURCE))) refuse(`The setup already has ${NEW_SOURCE}.`)
  if (git(setup, ["diff", "--cached", "--name-only"]).trim() !== "") refuse("The setup has staged changes; commit or unstage them first.")
  const dirty = git(setup, ["status", "--porcelain", "--", ...REFERENCE_SCOPES]).trim()
  if (dirty !== "") refuse(`The setup has uncommitted changes the cutover would move or rewrite:\n${dirty}`)

  const link = join(roots.config, "contexts")
  if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) refuse(`${link} is not a symlink to the setup.`)
  if (realpathSync(link) !== oldSource) refuse(`${link} does not point at ${oldSource}.`)
  if (isPresent(join(roots.config, "stations"))) refuse(`${join(roots.config, "stations")} already exists.`)

  const settings = readJson(join(roots.appState, SETTINGS))
  const keys = (["contextsDirectory", "stationsDirectory"] as const).filter((key) => key in settings)
  if (keys.length !== 1) refuse("settings.json must name exactly one stations directory.")
  const settingsKey = keys[0]!
  if (settings[settingsKey] !== link) refuse(`settings.json names ${String(settings[settingsKey])}, not ${link}.`)

  const ownershipPath = join(roots.appState, OWNERSHIP)
  const ownership = existsSync(ownershipPath)
    ? ((readJson(ownershipPath).stations ?? refuse("The ownership ledger has no stations.")) as Array<Record<string, unknown>>).map((entry) => ({
        stationId: String(entry.stationId), machineId: String(entry.machineId), confirmed: entry.confirmed === true,
        from: String(entry.sourceDirectory), to: moveOwnershipPath(String(entry.sourceDirectory), roots.config),
      }))
    : []
  const missing = ownership.filter((entry) => entry.from !== entry.to && !existsSync(entry.from))
  if (missing.length > 0) refuse(`Ownership names sources that do not exist: ${missing.map((entry) => entry.from).join(", ")}`)

  const tsconfigPath = join(roots.config, TSCONFIG)
  const tsconfig = existsSync(tsconfigPath) ? readFileSync(tsconfigPath, "utf8") : ""

  return {
    roots: { config: roots.config, appState: roots.appState, setup },
    setupHead: git(setup, ["rev-parse", "HEAD"]).trim(),
    stations: readdirSync(oldSource).filter((name) => existsSync(join(oldSource, name, "tend.station.ts"))).sort(),
    linkTarget: readlinkSync(link),
    settingsKey,
    ownership,
    staleLoads: staleLoadsOf(roots.appState, join(setup, NEW_SOURCE)),
    referenceFiles: referenceFilesOf(setup),
    hasTsconfigChange: tsconfig.includes("\"contexts/**/") && !tsconfig.includes("\"stations/**/"),
  }
}

const describePlan = (plan: Plan): string => [
  `setup ${plan.roots.setup} at ${plan.setupHead}`,
  `  ${OLD_SOURCE} -> ${NEW_SOURCE}: ${plan.stations.join(", ")}`,
  `  ${plan.referenceFiles.length} file(s) with path references rewritten`,
  `config ${plan.roots.config}`,
  `  contexts -> ${plan.linkTarget} becomes stations -> ${join(plan.roots.setup, NEW_SOURCE)}`,
  `  tsconfig.json include ${plan.hasTsconfigChange ? "moves to stations/**" : "unchanged"}`,
  `app state ${plan.roots.appState}`,
  `  settings.json ${plan.settingsKey} -> stationsDirectory ${join(plan.roots.config, "stations")}`,
  ...plan.ownership.map((entry) => `  ownership ${entry.stationId} on ${entry.machineId}${entry.confirmed ? "" : " (unconfirmed)"}: ${entry.from === entry.to ? "unchanged" : `-> ${entry.to}`}`),
  ...plan.staleLoads.map((load) => `  station load ${load.record.slice(0, 12)} (${load.phase}) names ${load.root}; archived to ${ARCHIVED_LOADS}/`),
].join("\n")

const writeManifest = (backup: string, manifest: Manifest) =>
  writeAtomically(join(backup, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 0o600)

const saveFile = (backup: string, name: string, path: string): SavedFile => {
  const bytes = readFileSync(path)
  copyFileSync(path, join(backup, "files", name))
  return { name, path, sha256: sha256(bytes), mode: statSync(path).mode & 0o777 }
}

const commitSetupMove = (plan: Plan): string => {
  const setup = plan.roots.setup
  git(setup, ["mv", OLD_SOURCE, NEW_SOURCE])
  for (const path of plan.referenceFiles) {
    const absolute = join(setup, path)
    writeAtomically(absolute, rewriteReferences(readFileSync(absolute, "utf8")), statSync(absolute).mode & 0o777)
  }
  if (plan.referenceFiles.length > 0) git(setup, ["add", "--", ...plan.referenceFiles])
  git(setup, ["commit", "--quiet", "-m", COMMIT_MESSAGE])
  return git(setup, ["rev-parse", "HEAD"]).trim()
}

const moveConfig = (plan: Plan) => {
  const { config, setup } = plan.roots
  unlinkSync(join(config, "contexts"))
  symlinkSync(join(setup, NEW_SOURCE), join(config, "stations"))
  if (!plan.hasTsconfigChange) return
  const path = join(config, TSCONFIG)
  writeAtomically(path, readFileSync(path, "utf8").replaceAll("\"contexts/**/", "\"stations/**/"), statSync(path).mode & 0o777)
}

const moveAppState = (plan: Plan) => {
  const { config, appState } = plan.roots
  const settingsPath = join(appState, SETTINGS)
  const settings = readJson(settingsPath)
  const moved = Object.fromEntries(Object.entries(settings).map(([key, value]) =>
    key === plan.settingsKey ? ["stationsDirectory", join(config, "stations")] : [key, value]))
  writeAtomically(settingsPath, `${JSON.stringify(moved, null, 2)}\n`, statSync(settingsPath).mode & 0o777)

  const ownershipPath = join(appState, OWNERSHIP)
  if (!existsSync(ownershipPath)) return
  const ledger = readJson(ownershipPath)
  const stations = (ledger.stations as Array<Record<string, unknown>>).map((entry) =>
    ({ ...entry, sourceDirectory: moveOwnershipPath(String(entry.sourceDirectory), config) }))
  writeAtomically(ownershipPath, `${JSON.stringify({ ...ledger, stations })}\n`, 0o600)
}

export const cutover = async (roots: Roots, backup: string, probe: DaemonProbe): Promise<Manifest> => {
  if (!isAbsolute(backup)) refuse("--backup must be absolute.")
  if (isPresent(backup)) refuse(`${backup} already exists; name a new backup directory.`)
  const plan = await preflight(roots, probe)
  mkdirSync(join(backup, "files"), { recursive: true, mode: 0o700 })
  const candidates: Array<[string, string]> = [
    [SETTINGS, join(plan.roots.appState, SETTINGS)],
    [OWNERSHIP, join(plan.roots.appState, OWNERSHIP)],
    [TSCONFIG, join(plan.roots.config, TSCONFIG)],
  ]
  const saved = candidates.filter(([, path]) => existsSync(path)).map(([name, path]) => saveFile(backup, name, path))
  let manifest: Manifest = { ...plan, version: 1, saved, steps: ["backup"], commit: null, status: "started" }
  writeManifest(backup, manifest)
  const record = (step: Step, commit: string | null = manifest.commit) => {
    manifest = { ...manifest, steps: [...manifest.steps, step], commit }
    writeManifest(backup, manifest)
  }

  if (plan.staleLoads.length > 0) {
    const archive = join(plan.roots.appState, ARCHIVED_LOADS)
    mkdirSync(archive, { mode: 0o700 })
    for (const load of plan.staleLoads) renameSync(join(plan.roots.appState, LOADS, load.record), join(archive, load.record))
  }
  record("loads")
  record("setup", commitSetupMove(plan))
  moveConfig(plan)
  record("config")
  moveAppState(plan)
  record("app-state")
  manifest = { ...manifest, status: "complete" }
  writeManifest(backup, manifest)
  return manifest
}

const restoreSetup = (manifest: Manifest) => {
  const { setup } = manifest.roots
  const commit = manifest.commit ?? refuse("The manifest has no setup commit.")
  const touched = [OLD_SOURCE, NEW_SOURCE, ...manifest.referenceFiles]
  if (git(setup, ["diff", "--name-only", commit, "HEAD", "--", ...touched]).trim() !== "") refuse("The setup changed the moved paths after the cutover; resolve by hand.")
  if (git(setup, ["status", "--porcelain", "--untracked-files=no", "--", ...touched]).trim() !== "") refuse("The setup has uncommitted changes in the moved paths; resolve by hand.")
  if (git(setup, ["diff", "--cached", "--name-only"]).trim() !== "") refuse("The setup has staged changes; commit or unstage them first.")
  if (isPresent(join(setup, OLD_SOURCE))) refuse(`${OLD_SOURCE} exists again; resolve by hand.`)
  renameSync(join(setup, NEW_SOURCE), join(setup, OLD_SOURCE))
  git(setup, ["rm", "-r", "-q", "--cached", "--", NEW_SOURCE])
  git(setup, ["checkout", `${commit}^`, "--", OLD_SOURCE, ...manifest.referenceFiles])
  git(setup, ["commit", "--quiet", "-m", ROLLBACK_MESSAGE])
  if (git(setup, ["diff", "--name-only", `${commit}^`, "HEAD", "--", ...touched]).trim() !== "") refuse("The setup did not return to its pre-cutover tree.")
}

const restoreConfig = (manifest: Manifest) => {
  const { config, setup } = manifest.roots
  const stations = join(config, "stations")
  if (lstatSync(stations, { throwIfNoEntry: false })?.isSymbolicLink() && readlinkSync(stations) === join(setup, NEW_SOURCE)) unlinkSync(stations)
  if (!isPresent(join(config, "contexts"))) symlinkSync(manifest.linkTarget, join(config, "contexts"))
}

const restoreSaved = (backup: string, saved: SavedFile) => {
  writeAtomically(saved.path, readFileSync(join(backup, "files", saved.name)), saved.mode)
  if (sha256(readFileSync(saved.path)) !== saved.sha256) refuse(`${saved.path} did not restore byte for byte.`)
}

const restoreLoads = (manifest: Manifest) => {
  if (manifest.staleLoads.length === 0) return
  const archive = join(manifest.roots.appState, ARCHIVED_LOADS)
  for (const load of manifest.staleLoads) {
    const archived = join(archive, load.record)
    if (isPresent(archived)) renameSync(archived, join(manifest.roots.appState, LOADS, load.record))
  }
  if (readdirSync(archive).length === 0) rmdirSync(archive)
}

export const readManifest = (backup: string): Manifest => {
  const manifest = readJson(join(backup, MANIFEST)) as unknown as Manifest
  if (manifest.version !== 1) refuse("The backup manifest is not one this tool wrote.")
  return manifest
}

/** Undoes exactly the steps the manifest records, newest first. */
export const rollback = async (backup: string, probe: DaemonProbe): Promise<Manifest> => {
  const manifest = readManifest(backup)
  if (manifest.status === "rolled-back") refuse("This cutover was already rolled back.")
  if (await probe(manifest.roots.appState)) refuse("A Tend daemon answers on this app state. Quit Tend first.")
  const done = new Set(manifest.steps)
  const savedNamed = (name: string) => manifest.saved.find((file) => file.name === name)
  if (done.has("app-state")) for (const name of [SETTINGS, OWNERSHIP]) {
    const saved = savedNamed(name)
    if (saved !== undefined) restoreSaved(backup, saved)
  }
  if (done.has("config")) {
    restoreConfig(manifest)
    const saved = savedNamed(TSCONFIG)
    if (saved !== undefined) restoreSaved(backup, saved)
  }
  if (done.has("setup")) restoreSetup(manifest)
  if (done.has("loads")) restoreLoads(manifest)
  const rolledBack: Manifest = { ...manifest, status: "rolled-back" }
  writeManifest(backup, rolledBack)
  return rolledBack
}

type BoardStation = { readonly id: string; readonly title: string; readonly frame: { readonly kind: string; readonly detail?: string } | null }

const boardSnapshot = async (appState: string): Promise<readonly BoardStation[]> => {
  const response = await fetch("http://tend.local/v1/board/stream", {
    unix: join(appState, "tend.sock"), signal: AbortSignal.timeout(15_000),
  } as RequestInit & { unix: string })
  if (!response.ok || response.body === null) refuse(`The daemon refused the board stream (${response.status}).`)
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let text = ""
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return refuse("The board stream ended before its snapshot.")
      text += decoder.decode(chunk.value, { stream: true })
      for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
        const line = JSON.parse(text.slice(0, end)) as { type?: string; snapshot?: { stations?: BoardStation[] } }
        text = text.slice(end + 1)
        if (line.type === "snapshot") return line.snapshot?.stations ?? []
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

/** After reopening: every moved station is on the board under its own id. */
export const verify = async (backup: string): Promise<{ readonly found: readonly BoardStation[]; readonly missing: readonly string[] }> => {
  const manifest = readManifest(backup)
  const board = await boardSnapshot(manifest.roots.appState)
  const found = manifest.stations.flatMap((name) => board.filter((station) => station.id === name || station.id === `dir:${name}`))
  const missing = manifest.stations.filter((name) => !found.some((station) => station.id === name || station.id === `dir:${name}`))
  return { found, missing }
}

const flagValue = (argv: readonly string[], flag: string): string => {
  const at = argv.indexOf(flag)
  return at === -1 || argv[at + 1] === undefined ? refuse(`${flag} is required.`) : argv[at + 1]!
}

const rootsOf = (argv: readonly string[]): Roots => ({
  config: flagValue(argv, "--config"), appState: flagValue(argv, "--app-state"), setup: flagValue(argv, "--setup"),
})

const main = async (argv: readonly string[]) => {
  const [command] = argv
  if (command === "preflight") {
    console.log(describePlan(await preflight(rootsOf(argv), daemonAnswers)))
    console.log("preflight passed; nothing was changed")
    return
  }
  if (command === "cutover") {
    const backup = flagValue(argv, "--backup")
    const manifest = await cutover(rootsOf(argv), backup, daemonAnswers).catch((error: unknown) => {
      console.error(`cutover stopped: ${error instanceof Error ? error.message : String(error)}`)
      if (existsSync(join(backup, MANIFEST))) console.error(`undo what was done with: bun ${relative(process.cwd(), import.meta.path)} rollback --backup ${backup}`)
      process.exit(1)
    })
    console.log(describePlan(manifest))
    console.log(`cutover complete; setup commit ${manifest.commit} (not pushed); backup ${backup}`)
    return
  }
  if (command === "rollback") {
    const backup = flagValue(argv, "--backup")
    const manifest = await rollback(backup, daemonAnswers)
    console.log(`rolled back ${[...manifest.steps].reverse().join(", ")}; the backup stays at ${backup}`)
    return
  }
  if (command === "verify") {
    const { found, missing } = await verify(flagValue(argv, "--backup"))
    for (const station of found) console.log(`${station.id}: ${station.frame === null ? "ok" : `${station.frame.kind}${station.frame.detail === undefined ? "" : ` (${station.frame.detail})`}`}`)
    if (missing.length > 0) refuse(`missing from the board: ${missing.join(", ")}`)
    console.log(`all ${found.length} moved stations are on the board`)
    return
  }
  refuse("Usage: cutover-stations-directory.ts preflight|cutover|rollback|verify (see the header for flags)")
}

if (import.meta.main) await main(Bun.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
