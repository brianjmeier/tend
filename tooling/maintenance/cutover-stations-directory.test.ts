import { afterEach, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"

import { ARCHIVED_LOADS, cutover, preflight, rewriteReferences, rollback, type DaemonProbe, type Roots } from "./cutover-stations-directory"

const quiet: DaemonProbe = async () => false
const answering: DaemonProbe = async () => true
const LOAD = "a".repeat(64)
const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout
}

const write = (path: string, text: string, mode = 0o644) => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, text, { mode })
}

const installation = (): Roots & { readonly root: string } => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-stations-cutover-")))
  roots.push(root)
  const setup = join(root, "setup"), config = join(root, "config"), appState = join(root, "app")
  const tend = join(setup, "brian-setup", "tend")
  write(join(tend, "contexts", "alpha", "tend.station.ts"), "export default {}\n")
  write(join(tend, "contexts", "beta", "tend.station.ts"), "export default {}\n")
  write(join(tend, "tests", "alpha.test.ts"), 'import "../../contexts/alpha/tend.station"\nconst words = "two contexts"\n')
  write(join(setup, "brian-setup", "scripts", "bootstrap-machine.sh"), 'test -d "$tend_root/contexts"\n')
  write(join(tend, "contexts", "alpha", "scratch"), "ignored but moved\n")
  write(join(tend, ".gitignore"), "scratch\n")
  git(setup, "init", "-q")
  git(setup, "config", "user.name", "Cutover Test")
  git(setup, "config", "user.email", "cutover@example.invalid")
  git(setup, "add", ".")
  git(setup, "commit", "-q", "-m", "setup")

  mkdirSync(config)
  symlinkSync(join(tend, "contexts"), join(config, "contexts"))
  write(join(config, "tsconfig.json"), '{ "include": ["contexts/**/*.ts", "ui/**/*.ts"] }\n')
  write(join(appState, "settings.json"), `${JSON.stringify({ appearance: "light", contextsDirectory: join(config, "contexts") }, null, 2)}\n`, 0o600)
  write(join(appState, "remote-station-ownership-v1.json"), `${JSON.stringify({ version: 1, stations: [
    { stationId: "alpha", machineId: "brian@dev", host: "dev", sourceDirectory: join(config, "contexts", "alpha"), sourceName: "alpha", fingerprint: "1", title: "Alpha", terminalId: "zellij", confirmed: true },
  ] })}\n`, 0o600)
  write(join(appState, "station-loads", LOAD, "journal", "admission-b.json"), JSON.stringify({ authority: { destinationRoot: { directory: join(tend, "contexts") } } }), 0o600)
  write(join(appState, "station-loads", LOAD, "journal", "progress-b.json"), JSON.stringify({ phase: "replacement-completed" }), 0o600)
  return { root, setup, config, appState }
}

/** Every entry under a directory: file bytes and mode, or a link's target. */
const inventory = (directory: string): Record<string, string> => {
  const entries: Record<string, string> = {}
  const walk = (path: string) => {
    for (const name of readdirSync(path)) {
      const child = join(path, name), key = relative(directory, child)
      if (name === ".git") continue
      const entry = lstatSync(child)
      if (entry.isSymbolicLink()) entries[key] = `link ${readlinkSync(child)}`
      else if (entry.isDirectory()) { entries[key] = `dir ${(entry.mode & 0o777).toString(8)}`; walk(child) }
      else entries[key] = `file ${(entry.mode & 0o777).toString(8)} ${readFileSync(child, "utf8")}`
    }
  }
  walk(directory)
  return entries
}

test("path references move and words stay", () => {
  expect(rewriteReferences('import "../../contexts/x"; join(a, "contexts"); "$r/contexts" --contexts-directory')).toBe(
    'import "../../stations/x"; join(a, "stations"); "$r/stations" --stations-directory')
  expect(rewriteReferences("two contexts; canvas.contexts; contexts.links-1; pre-contexts/")).toBe(
    "two contexts; canvas.contexts; contexts.links-1; pre-contexts/")
})

test("a refused preflight changes nothing", async () => {
  const install = installation()
  const before = inventory(install.root)
  await expect(preflight(install, answering)).rejects.toThrow("Quit Tend first")
  await expect(cutover(install, join(install.root, "backup"), answering)).rejects.toThrow("Quit Tend first")
  writeFileSync(join(install.setup, "brian-setup", "tend", "tests", "alpha.test.ts"), "edited\n")
  await expect(preflight(install, quiet)).rejects.toThrow("uncommitted changes")
  git(install.setup, "checkout", "--", ".")
  expect(inventory(install.root)).toEqual(before)
})

test("the cutover moves source, config and app state to stations/, and rollback restores every byte", async () => {
  const install = installation()
  const before = inventory(install.root)
  const backup = join(install.root, "backup")
  const tend = join(install.setup, "brian-setup", "tend")

  const manifest = await cutover(install, backup, quiet)

  expect(manifest.status).toBe("complete")
  expect(manifest.stations).toEqual(["alpha", "beta"])
  expect(realpathSync(join(install.config, "stations"))).toBe(join(tend, "stations"))
  expect(lstatSync(join(install.config, "contexts"), { throwIfNoEntry: false })).toBeUndefined()
  expect(readFileSync(join(tend, "stations", "alpha", "scratch"), "utf8")).toBe("ignored but moved\n")
  expect(readFileSync(join(tend, "tests", "alpha.test.ts"), "utf8")).toBe('import "../../stations/alpha/tend.station"\nconst words = "two contexts"\n')
  expect(git(install.setup, "status", "--porcelain")).toBe("")
  expect(git(install.setup, "log", "--format=%s", "-1").trim()).toBe("refactor(tend): the setup's stations live in stations/, not contexts/")
  expect(JSON.parse(readFileSync(join(install.appState, "settings.json"), "utf8"))).toEqual({ appearance: "light", stationsDirectory: join(install.config, "stations") })
  expect(JSON.parse(readFileSync(join(install.appState, "remote-station-ownership-v1.json"), "utf8")).stations[0].sourceDirectory).toBe(join(install.config, "stations", "alpha"))
  expect(lstatSync(join(install.appState, "remote-station-ownership-v1.json")).mode & 0o777).toBe(0o600)
  expect(readFileSync(join(install.config, "tsconfig.json"), "utf8")).toBe('{ "include": ["stations/**/*.ts", "ui/**/*.ts"] }\n')
  expect(readdirSync(join(install.appState, "station-loads"))).toEqual([])
  expect(readdirSync(join(install.appState, ARCHIVED_LOADS))).toEqual([LOAD])

  await expect(preflight(install, quiet)).rejects.toThrow()
  const undone = await rollback(backup, quiet)

  expect(undone.status).toBe("rolled-back")
  const after = inventory(install.root)
  for (const key of Object.keys(after).filter((path) => path === "backup" || path.startsWith("backup/"))) delete after[key]
  expect(after).toEqual(before)
  expect(git(install.setup, "diff", "HEAD~2", "HEAD", "--stat")).toBe("")
  await expect(rollback(backup, quiet)).rejects.toThrow("already rolled back")
})
