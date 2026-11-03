import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import type { ManagedCommandResult } from "./lib/managed-command"
import type { Setup } from "./settings"
import { setupInStep } from "./setup-check"

const garbage: string[] = []
afterEach(async () => {
  for (const path of garbage.splice(0)) await rm(path, { recursive: true, force: true })
})

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "upkeep", GIT_AUTHOR_EMAIL: "upkeep@example.test", GIT_COMMITTER_NAME: "upkeep", GIT_COMMITTER_EMAIL: "upkeep@example.test",
}

const run = async (argv: readonly string[], cwd: string): Promise<ManagedCommandResult> => {
  const child = Bun.spawn([...argv], { cwd, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...GIT_ENV }, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exitCode, stdout, stderr }
}

const sh = async (cwd: string, ...argv: string[]): Promise<string> => {
  const result = await run(argv, cwd)
  if (result.exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${result.stderr}`)
  return result.stdout.trim()
}

const put = async (root: string, files: Record<string, string>) => {
  for (const [path, body] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), body)
  }
}

const repository = async (scratch: string, name: string, files: Record<string, string>, more: (seed: string) => Promise<void> = async () => {}) => {
  const seed = join(scratch, `${name}-seed`)
  await put(seed, files)
  await more(seed)
  await sh(seed, "git", "init", "--quiet", "-b", "main")
  await sh(seed, "git", "add", ".")
  await sh(seed, "git", "commit", "--quiet", "-m", "seed")
  await sh(scratch, "git", "clone", "--quiet", "--bare", seed, join(scratch, `${name}.git`))
  return seed
}

const BRIAN = "examples/stations/brian"
const TREE = "brian-setup/tend"

const world = async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-upkeep-setup-check-")))
  garbage.push(scratch)
  const tendSeed = await repository(scratch, "tend", {
    [`${BRIAN}/lib/lanes.ts`]: "lanes v1\n",
    [`${BRIAN}/stations/fixers/station.ts`]: "prs v1\n",
    [`${BRIAN}/stations/fixers/example-settings.ts`]: "export const machine = \"dev-example\"\n",
    [`${BRIAN}/stations/workers/station.ts`]: "workers v1\n",
  }, (seed) => symlink("../../lib", join(seed, BRIAN, "stations/fixers/lib")))
  await put(tendSeed, { [`${BRIAN}/lib/lanes.ts`]: "lanes v2\n", [`${BRIAN}/stations/fixers/station.ts`]: "prs v2\n" })
  await sh(tendSeed, "git", "commit", "--quiet", "-am", "fix(prs): v2")
  await sh(tendSeed, "git", "push", "--quiet", join(scratch, "tend.git"), "main")
  const commit = await sh(tendSeed, "git", "rev-parse", "HEAD")
  const tend = join(scratch, "tend")
  await sh(scratch, "git", "clone", "--quiet", join(scratch, "tend.git"), tend)
  await sh(tend, "git", "reset", "--quiet", "--hard", "HEAD~1")
  await repository(scratch, "ai-sharing", {
    [`${TREE}/lib/lanes.ts`]: "lanes v2\n",
    [`${TREE}/contexts/fixers/station.ts`]: "prs v2\n",
    [`${TREE}/contexts/fixers/lib/lanes.ts`]: "lanes v2\n",
    [`${TREE}/contexts/fixers/example-settings.ts`]: "export const machine = \"dev-brian\"\n",
    [`${TREE}/contexts/fixers/settings.json`]: "{}\n",
    [`${TREE}/contexts/workers/station.ts`]: "workers v0\n",
    "brian-setup/opencode/spend.json": "{}\n",
  })
  const live = join(scratch, "ai-sharing")
  await sh(scratch, "git", "clone", "--quiet", join(scratch, "ai-sharing.git"), live)
  const setup: Setup = { repository: "ai-sharing", checkout: live, root: TREE, stations: "contexts" }
  const check = () => setupInStep(run, setup, tend, commit)
  return { live, check, commit }
}

test("a clean, pushed setup tree that matches the landed commit lets landed through", async () => {
  const w = await world()
  await expect(w.check()).resolves.toBeUndefined()
})

test("an untracked lib file in the setup tree refuses landed and names it", async () => {
  const w = await world()
  await put(w.live, { [`${TREE}/lib/reviewer-requests.ts`]: "new\n", [`${TREE}/lib/reviewer-requests.test.ts`]: "new\n" })
  await expect(w.check()).rejects.toThrow("ai-sharing holds station files nobody committed: lib/reviewer-requests.test.ts, lib/reviewer-requests.ts; commit and push them, then call landed again.")
})

test("files outside the setup tree do not refuse landed", async () => {
  const w = await world()
  await put(w.live, { "brian-setup/opencode/spend.json": "{ \"spent\": 1 }\n" })
  await expect(w.check()).resolves.toBeUndefined()
})

test("a committed but unpushed sync refuses landed as not pushed", async () => {
  const w = await world()
  await put(w.live, { [`${TREE}/contexts/fixers/notes.md`]: "x\n" })
  await sh(w.live, "git", "add", ".")
  await sh(w.live, "git", "commit", "--quiet", "-m", "sync")
  await expect(w.check()).rejects.toThrow("not pushed")
})

test("a lib file whose bytes differ from the landed commit refuses landed and names it; the station's settings files are left alone", async () => {
  const w = await world()
  await put(w.live, { [`${TREE}/lib/lanes.ts`]: "lanes v1\n", [`${TREE}/contexts/fixers/settings.json`]: "{ \"x\": 1 }\n" })
  await sh(w.live, "git", "commit", "--quiet", "-am", "stale")
  await sh(w.live, "git", "push", "--quiet", "origin", "main")
  await expect(w.check()).rejects.toThrow(/differ from tend [0-9a-f]+: lib\/lanes\.ts; /)
})

test("a station file missing from the setup tree refuses landed and names it", async () => {
  const w = await world()
  await sh(w.live, "git", "rm", "--quiet", `${TREE}/contexts/fixers/lib/lanes.ts`)
  await sh(w.live, "git", "commit", "--quiet", "-m", "lost")
  await sh(w.live, "git", "push", "--quiet", "origin", "main")
  await expect(w.check()).rejects.toThrow("contexts/fixers/lib/lanes.ts")
})

test("a commit that is not a hex id is refused before git sees it", async () => {
  const w = await world()
  const ran: string[][] = []
  const watched = (argv: readonly string[], cwd: string) => { ran.push([...argv]); return run(argv, cwd) }
  const setup: Setup = { repository: "ai-sharing", checkout: w.live, root: TREE, stations: "contexts" }
  await expect(setupInStep(watched, setup, "/nowhere", "--output=/tmp/owned")).rejects.toThrow("is not a commit id")
  expect(ran).toEqual([])
})
