import { join } from "node:path"

import type { ManagedCommandResult } from "./lib/managed-command"
import type { Setup } from "./settings"

export type SetupRun = (argv: readonly string[], cwd: string) => Promise<ManagedCommandResult>

const SOURCE = "examples/stations/brian"
const SETUP_OWNED = new Set(["lib", "types", "node_modules"])
const SETTINGS = new Set(["settings.json", "example-settings.ts"])
const LINKS = new Set(["120000", "160000"])
const NAMED = 12
const COMMIT = /^[0-9a-f]{7,40}$/

const refused = (reason: string): never => { throw new Error(reason) }

const git = async (run: SetupRun, cwd: string, args: readonly string[], what: string): Promise<string> => {
  const result = await run(["git", ...args], cwd)
  if (result.exitCode !== 0) refused(`git could not ${what}: ${`${result.stdout}${result.stderr}`.trim()}`)
  return result.stdout
}

const namesOf = (paths: readonly string[]): string => {
  const sorted = [...paths].sort()
  const more = sorted.length > NAMED ? `, and ${sorted.length - NAMED} more` : ""
  return `${sorted.slice(0, NAMED).join(", ")}${more}`
}

const blobsUnder = (listing: string, prefix: string): Map<string, string> => {
  const blobs = new Map<string, string>()
  for (const line of listing.split("\n")) {
    const [meta = "", path = ""] = line.split("\t")
    const [mode = "", , hash = ""] = meta.split(" ")
    if (path.startsWith(prefix) && !LINKS.has(mode)) blobs.set(path.slice(prefix.length), hash)
  }
  return blobs
}

const stationFile = (path: string): boolean => {
  const [, ...rest] = path.split("/")
  return !SETUP_OWNED.has(rest[0] ?? "") && !(rest.length === 1 && SETTINGS.has(rest[0]!))
}

const expectedOf = (tend: Map<string, string>, stations: string, touched: readonly string[]): Map<string, string> => {
  const expected = new Map<string, string>()
  for (const [path, hash] of tend) {
    if (path.startsWith("lib/")) {
      expected.set(path, hash)
      for (const name of touched) expected.set(`${stations}/${name}/${path}`, hash)
    } else if (stationFile(path.slice("stations/".length))) {
      expected.set(`${stations}/${path.slice("stations/".length)}`, hash)
    }
  }
  return expected
}

const actualOf = (live: Map<string, string>, stations: string): Map<string, string> =>
  new Map([...live].filter(([path]) => path.startsWith("lib/") || path.split("/")[2] === "lib" || stationFile(path.slice(stations.length + 1))))

const committedAndPushed = async (run: SetupRun, setup: Setup): Promise<void> => {
  const dirty = await git(run, setup.checkout, ["status", "--porcelain", "--untracked-files=all", "--", setup.root], "read the setup checkout's status")
  const files = dirty.split("\n").filter((line) => line.trim() !== "").map((line) => line.slice(3).replace(`${setup.root}/`, ""))
  if (files.length > 0) refused(`ai-sharing holds station files nobody committed: ${namesOf(files)}; commit and push them, then call landed again.`)
  await git(run, setup.checkout, ["fetch", "--quiet", "origin", "main"], "fetch ai-sharing main")
  const [ahead = "0"] = (await git(run, setup.checkout, ["rev-list", "--left-right", "--count", "HEAD...FETCH_HEAD"], "compare ai-sharing with origin")).trim().split(/\s+/)
  if (ahead !== "0") refused(`ai-sharing's main holds ${ahead} commit(s) that are not pushed; push ai-sharing main, then call landed again.`)
}

export const setupInStep = async (run: SetupRun, setup: Setup, tendCheckout: string, commit: string): Promise<void> => {
  if (!COMMIT.test(commit)) refused(`"${commit}" is not a commit id; name the tend commit on main by its hex id, then call landed again.`)
  await committedAndPushed(run, setup)
  await git(run, tendCheckout, ["fetch", "--quiet", "origin", "main"], "fetch tend main")
  const changed = await git(run, tendCheckout, ["diff", "--name-only", `${commit}~1`, commit, "--", `${SOURCE}/stations`], `read what tend ${commit} changed`)
  const touched = [...new Set(changed.split("\n").map((path) => path.slice(`${SOURCE}/stations/`.length).split("/")).filter((parts) => parts.length > 1).map((parts) => parts[0]!))]
  const tendPaths = [`${SOURCE}/lib`, ...touched.map((name) => `${SOURCE}/stations/${name}`)]
  const setupPaths = [join(setup.root, "lib"), ...touched.map((name) => join(setup.root, setup.stations, name))]
  const tend = blobsUnder(await git(run, tendCheckout, ["ls-tree", "-r", commit, "--", ...tendPaths], `read tend ${commit}`), `${SOURCE}/`)
  const live = blobsUnder(await git(run, setup.checkout, ["ls-tree", "-r", "HEAD", "--", ...setupPaths], "read ai-sharing main"), `${setup.root}/`)
  const expected = expectedOf(tend, setup.stations, touched)
  const actual = actualOf(live, setup.stations)
  const differing = [...new Set([...expected.keys(), ...actual.keys()])].filter((path) => expected.get(path) !== actual.get(path))
  if (differing.length > 0) refused(`ai-sharing's station files differ from tend ${commit}: ${namesOf(differing)}; run sync-setup from a clone at that commit, commit and push, then call landed again.`)
}
