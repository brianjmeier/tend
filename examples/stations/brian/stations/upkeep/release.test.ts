import { afterEach, expect, test } from "bun:test"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedCommandResult } from "./lib/managed-command"
import { carryingRelease, type ReleaseIo } from "./release"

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

const commit = async (cwd: string, file: string, text: string, subject: string): Promise<string> => {
  await writeFile(join(cwd, file), text)
  await sh(cwd, "git", "add", file)
  await sh(cwd, "git", "commit", "-q", "-m", subject)
  return sh(cwd, "git", "rev-parse", "HEAD")
}

const rebasedRelease = async (tagged: boolean) => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "tend-upkeep-release-")))
  garbage.push(base)
  const origin = join(base, "origin.git")
  const releaser = join(base, "releaser")
  const builder = join(base, "builder")
  const checkout = join(base, "checkout")
  await sh(base, "git", "init", "-q", "--bare", "-b", "main", origin)
  await sh(base, "git", "clone", "-q", origin, releaser)
  const before = await commit(releaser, "README.md", "tend\n", "fix(stations): before the build")
  await sh(releaser, "git", "push", "-q", "origin", "main")
  await sh(base, "git", "clone", "-q", origin, builder)
  await commit(releaser, "version.txt", "0.0.1-alpha.191\n", "chore(release): 0.0.1-alpha.191")
  if (tagged) {
    await sh(releaser, "git", "tag", "v0.0.1-alpha.191")
    await sh(releaser, "git", "push", "-q", "origin", "refs/tags/v0.0.1-alpha.191")
  }
  const built = await sh(releaser, "git", "rev-parse", "HEAD")
  const missed = await commit(builder, "fix.txt", "R-2\n", "fix(stations): landed while the build ran")
  await sh(builder, "git", "push", "-q", "origin", "main")
  await sh(releaser, "git", "fetch", "-q", "origin")
  await sh(releaser, "git", "rebase", "-q", "origin/main")
  await sh(releaser, "git", "commit", "--amend", "-q", "--no-edit", "--trailer", `Built-From: ${built}`)
  await sh(releaser, "git", "push", "-q", "origin", "main")
  await sh(base, "git", "clone", "-q", origin, checkout)
  const logged: string[] = []
  const io: ReleaseIo = { run: (argv) => run(argv, checkout), log: (line) => { logged.push(line) } }
  return { io, before, missed, logged }
}

const waitingFor = (release: { before: string; missed: string }) => [{ id: "R-1", commit: release.before }, { id: "R-2", commit: release.missed }]

test("a fix that landed after the build but below the rebased release commit waits for the next install", async () => {
  const release = await rebasedRelease(true)
  const carried = await carryingRelease(release.io, async () => ({ line: "alpha.191 is running" }), new Map(), waitingFor(release))
  expect(carried).toEqual(["R-1"])
})

test("a release with no tag naming its build carries nothing, and the log says why", async () => {
  const release = await rebasedRelease(false)
  const carried = await carryingRelease(release.io, async () => ({ line: "alpha.191 is running" }), new Map(), waitingFor(release))
  expect(carried).toEqual([])
  expect(release.logged.join("\n")).toContain("no tag names the build of alpha.191")
})
