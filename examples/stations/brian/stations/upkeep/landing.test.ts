import { afterEach, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { StationLoadInput } from "tend"

import type { Fix } from "./fixes"
import { landFixFrom, type LandingIo } from "./landing"
import type { ManagedCommandResult } from "./lib/managed-command"
import type { Setup } from "./settings"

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

const STATION = "brian-setup/tend/contexts/prs"
const fix: Fix = {
  id: "F-1", stationId: "prs", machine: "brian@dev-brian", title: "Pull requests", destinationName: "prs", failure: { kind: "loop-failing", detail: "It threw.", stack: [] },
  fixer: "sess-fixer", expectedSourceDigest: "d-0", phase: "fixing", landings: [], watchingSince: null, reason: null, openedAt: 0,
}
const change = { subject: "Read the head only when the queue holds one", body: "Upkeep fixer F-1" }

const world = async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-upkeep-landing-")))
  garbage.push(scratch)
  const origin = join(scratch, "origin.git")
  const seed = join(scratch, "seed")
  await mkdir(join(seed, STATION), { recursive: true })
  await mkdir(join(seed, "brian-setup/opencode"), { recursive: true })
  await writeFile(join(seed, STATION, "queue.ts"), "export const head = (queue: string[]) => queue[0]!\n")
  await writeFile(join(seed, STATION, "queue.test.ts"), "import { expect, test } from \"bun:test\"\nimport { head } from \"./queue\"\ntest(\"the head\", () => { expect(head([\"a\"])).toBe(\"a\") })\n")
  await writeFile(join(seed, "brian-setup/tend/contexts/workers.ts"), "export const workers = 1\n")
  await writeFile(join(seed, "brian-setup/opencode/spend.json"), "{}\n")
  await sh(seed, "git", "init", "--quiet", "-b", "main")
  await sh(seed, "git", "add", ".")
  await sh(seed, "git", "commit", "--quiet", "-m", "setup")
  await sh(scratch, "git", "clone", "--quiet", "--bare", seed, origin)
  const live = join(scratch, "live")
  const clone = join(scratch, "clone")
  const other = join(scratch, "other")
  for (const checkout of [live, clone, other]) await sh(scratch, "git", "clone", "--quiet", origin, checkout)
  await sh(clone, "git", "checkout", "--quiet", "-b", "fix/prs")
  await writeFile(join(clone, STATION, "queue.ts"), "export const head = (queue: string[]) => queue[0] ?? null\n")
  await sh(clone, "git", "commit", "--quiet", "-am", "fix the head")
  const setup: Setup = { repository: "ai-sharing", checkout: live, root: "brian-setup/tend", stations: "contexts" }
  const loads: StationLoadInput[] = []
  let duringLoad = async () => {}
  let duringTests = async () => {}
  const io: LandingIo = {
    run: async (argv, options) => {
      if (argv[0] === "bun") await duringTests()
      return run(argv, options.cwd)
    },
    load: async (input) => {
      loads.push(input)
      if (input.source.machine !== "local") throw new Error("Upkeep lands from this Mac.")
      await rm(join(live, STATION), { recursive: true })
      await cp(input.source.directory, join(live, STATION), { recursive: true })
      await duringLoad()
      return { requestId: input.requestId, stationId: "prs", sourceDigest: "d-1", destinationName: "prs", activation: { machine: "brian@dev-brian", fingerprint: "fp-1", revision: 2 }, viewStatus: "absent" }
    },
    now: () => 7,
    newId: () => "id",
  }
  const pushFromOther = async (path: string, text: string) => {
    await sh(other, "git", "pull", "--quiet", "--ff-only")
    await mkdir(join(other, path, ".."), { recursive: true })
    await writeFile(join(other, path), text)
    await sh(other, "git", "add", path)
    await sh(other, "git", "commit", "--quiet", "-m", `other: ${path}`)
    await sh(other, "git", "push", "--quiet", "origin", "HEAD:main")
  }
  const brianIsMidWork = async () => {
    await writeFile(join(live, "brian-setup/opencode/spend.json"), "{\"spent\": 3}\n")
    await writeFile(join(live, "brian-setup/opencode/cache.jsonl"), "{}\n")
    await writeFile(join(live, "brian-setup/tend/contexts/workers.ts"), "export const workers = 2\n")
    await sh(live, "git", "add", "brian-setup/tend/contexts/workers.ts")
  }
  const land = () => landFixFrom(io, setup, fix, clone, change)
  const originLog = () => sh(origin, "git", "log", "--format=%s", "main")
  const originFiles = (rev: string) => sh(origin, "git", "show", "--name-only", "--format=", rev)
  return { live, clone, loads, land, pushFromOther, brianIsMidWork, originLog, originFiles, onLoad: (work: () => Promise<void>) => { duringLoad = work }, onTests: (work: () => Promise<void>) => { duringTests = work } }
}

test("a landing commits only the station's files on main and pushes them, and Brian's own changes stay his, uncommitted and staged as he left them", async () => {
  const w = await world()
  await w.brianIsMidWork()
  const landing = await w.land()
  expect(landing.recorded).toEqual({ kind: "pushed", commit: expect.stringMatching(/^[0-9a-f]{40}$/) })
  expect(await w.originLog()).toBe(`${change.subject}\nsetup`)
  expect(await w.originFiles("main")).toBe(`${STATION}/queue.ts`)
  expect((await run(["git", "status", "--porcelain"], w.live)).stdout).toBe([" M brian-setup/opencode/spend.json", "M  brian-setup/tend/contexts/workers.ts", "?? brian-setup/opencode/cache.jsonl"].join("\n") + "\n")
  expect(await readFile(join(w.live, "brian-setup/opencode/spend.json"), "utf8")).toBe("{\"spent\": 3}\n")
})

test("a live checkout behind origin takes origin's main first, then lands on top of it", async () => {
  const w = await world()
  await w.brianIsMidWork()
  await w.pushFromOther("brian-setup/tend/contexts/tunnels.ts", "export const tunnels = 1\n")
  const landing = await w.land()
  expect(landing.recorded.kind).toBe("pushed")
  expect(await w.originLog()).toBe(`${change.subject}\nother: brian-setup/tend/contexts/tunnels.ts\nsetup`)
  expect(await w.originFiles("main")).toBe(`${STATION}/queue.ts`)
})

test("origin moving between the checks and the push is taken in, and the fix is pushed on top of it", async () => {
  const w = await world()
  await w.brianIsMidWork()
  w.onLoad(() => w.pushFromOther("brian-setup/tend/contexts/shells.ts", "export const shells = 1\n"))
  const landing = await w.land()
  expect(landing.recorded.kind).toBe("pushed")
  expect(await w.originLog()).toBe(`${change.subject}\nother: brian-setup/tend/contexts/shells.ts\nsetup`)
  expect(await w.originFiles("main")).toBe(`${STATION}/queue.ts`)
  expect((await run(["git", "status", "--porcelain"], w.live)).stdout).toBe([" M brian-setup/opencode/spend.json", "M  brian-setup/tend/contexts/workers.ts", "?? brian-setup/opencode/cache.jsonl"].join("\n") + "\n")
})

test("changes nobody committed in the station's own folder refuse the landing before anything is loaded", async () => {
  const w = await world()
  await writeFile(join(w.live, STATION, "notes.md"), "Brian's notes\n")
  await expect(w.land()).rejects.toThrow("contexts/prs holds changes nobody committed in the live checkout")
  expect(w.loads).toEqual([])
  expect(await w.originLog()).toBe("setup")
})

test("a live main holding commits origin does not refuses, so Brian's own commits are never pushed for him", async () => {
  const w = await world()
  await writeFile(join(w.live, "brian-setup/opencode/spend.json"), "{\"spent\": 1}\n")
  await sh(w.live, "git", "commit", "--quiet", "-am", "Brian's local commit")
  await expect(w.land()).rejects.toThrow("holds 1 commit(s) origin does not")
  expect(w.loads).toEqual([])
  expect(await w.originLog()).toBe("setup")
})

test("origin changing the station after the clone's base refuses, so the landing never undoes it", async () => {
  const w = await world()
  await w.pushFromOther(`${STATION}/lanes.ts`, "export const lanes = 1\n")
  await expect(w.land()).rejects.toThrow("Origin main changed contexts/prs since your clone's base")
  expect(w.loads).toEqual([])
})

test("a live checkout off main refuses before anything is loaded", async () => {
  const w = await world()
  await sh(w.live, "git", "checkout", "--quiet", "-b", "brian/try")
  await expect(w.land()).rejects.toThrow("The live checkout is on brian/try, not main")
  expect(w.loads).toEqual([])
})

test("a live checkout on no branch refuses, saying so, before anything is loaded", async () => {
  const w = await world()
  await sh(w.live, "git", "checkout", "--quiet", "--detach")
  await expect(w.land()).rejects.toThrow("The live checkout is on no branch, not main")
  expect(w.loads).toEqual([])
})

test("a git step that fails names its exit and git's own cause, and nothing lands", async () => {
  const w = await world()
  await sh(w.live, "git", "remote", "set-url", "origin", join(w.live, "..", "gone.git"))
  await expect(w.land()).rejects.toThrow(/^git could not fetch ai-sharing main into the live checkout: git exited with status 128\. fatal: .*gone\.git.* Nothing landed\.$/s)
  expect(w.loads).toEqual([])
})

test("changes nobody committed in the setup's root lib refuse the landing before anything is loaded", async () => {
  const w = await world()
  await mkdir(join(w.live, "brian-setup/tend/lib"), { recursive: true })
  await writeFile(join(w.live, "brian-setup/tend/lib/reviewer-requests.ts"), "export const requests = []\n")
  await expect(w.land()).rejects.toThrow("lib holds changes nobody committed in the live checkout (brian-setup/tend/lib/reviewer-requests.ts)")
  expect(w.loads).toEqual([])
})

test("changes Brian makes in the station's folder while the clone's tests run refuse the landing before it overwrites them", async () => {
  const w = await world()
  w.onTests(() => writeFile(join(w.live, STATION, "queue.ts"), "export const head = (queue: string[]) => queue.at(0)\n"))
  await expect(w.land()).rejects.toThrow("contexts/prs holds changes nobody committed in the live checkout")
  expect(w.loads).toEqual([])
  expect(await readFile(join(w.live, STATION, "queue.ts"), "utf8")).toBe("export const head = (queue: string[]) => queue.at(0)\n")
})

test("an untracked file in the station's folder refuses even when the checkout hides untracked files from status", async () => {
  const w = await world()
  await sh(w.live, "git", "config", "status.showUntrackedFiles", "no")
  await writeFile(join(w.live, STATION, "notes.md"), "Brian's notes\n")
  await expect(w.land()).rejects.toThrow("contexts/prs holds changes nobody committed in the live checkout")
  expect(w.loads).toEqual([])
})

test("origin changing the station while the clone's tests run refuses, so the landing never undoes it", async () => {
  const w = await world()
  w.onTests(() => w.pushFromOther(`${STATION}/lanes.ts`, "export const lanes = 1\n"))
  await expect(w.land()).rejects.toThrow("Origin main changed contexts/prs")
  expect(w.loads).toEqual([])
  expect(await w.originLog()).toBe(`other: ${STATION}/lanes.ts\nsetup`)
})

test("a commit Brian makes on the live main while the fix loads is never pushed for him", async () => {
  const w = await world()
  w.onLoad(async () => {
    await writeFile(join(w.live, "brian-setup/opencode/spend.json"), "{\"spent\": 1}\n")
    await sh(w.live, "git", "commit", "--quiet", "-m", "Brian's local commit", "--", "brian-setup/opencode/spend.json")
  })
  const landing = await w.land()
  expect(landing.recorded).toEqual({ kind: "unpushed", commit: expect.stringMatching(/^[0-9a-f]{40}$/), reason: expect.stringContaining("commit(s) origin does not") })
  expect(await w.originLog()).toBe("setup")
})
