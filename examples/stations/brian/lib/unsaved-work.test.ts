import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ManagedCommandRunner } from "./managed-command"
import { unsavedWorkIn } from "./unsaved-work"

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})
const temp = (prefix: string): string => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(path)
  return path
}
const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main", "-c", "protocol.file.allow=always"]
const git = (cwd: string, ...argv: string[]): string => {
  const ran = Bun.spawnSync(["git", ...IDENTITY, ...argv], { cwd })
  if (ran.exitCode !== 0) throw new Error(`git ${argv.join(" ")}: ${ran.stderr.toString()}`)
  return ran.stdout.toString().trim()
}
const runner: ManagedCommandRunner = {
  run: async (argv) => {
    const ran = Bun.spawnSync([argv[0]!, ...IDENTITY, ...argv.slice(1)])
    return { exitCode: ran.exitCode, stdout: ran.stdout.toString(), stderr: ran.stderr.toString() }
  },
}
const commit = (cwd: string, text: string) => {
  writeFileSync(join(cwd, "a.ts"), `${text}\n`)
  git(cwd, "add", ".")
  git(cwd, "commit", "-m", text)
  return git(cwd, "rev-parse", "HEAD")
}
const published = () => {
  const remote = temp("tend-remote-")
  git(remote, "init", "--bare", "-b", "main")
  const seed = join(temp("tend-seed-"), "checkout")
  git(remote, "clone", remote, seed)
  commit(seed, "one")
  git(seed, "push", "origin", "main")
  return { remote, seed }
}

test("a detached HEAD on a commit GitHub's branch already holds is saved", async () => {
  const { remote, seed } = published()
  commit(seed, "two")
  git(seed, "push", "origin", "main")
  const clone = join(temp("tend-clone-"), "checkout")
  git(remote, "clone", remote, clone)
  git(clone, "checkout", "--detach", "HEAD~1")
  expect(await unsavedWorkIn(runner, { cwd: clone, heads: [] })).toBeNull()
})

test("a branch GitHub deleted after its squash-merge is saved when its tip is in the PR's final head", async () => {
  const { remote, seed } = published()
  const clone = join(temp("tend-clone-"), "checkout")
  git(remote, "clone", remote, clone)
  git(clone, "checkout", "-b", "feature")
  const ran = commit(clone, "fix")
  git(clone, "push", "origin", "feature")
  git(seed, "fetch", "origin", "feature")
  git(seed, "checkout", "-b", "feature", "FETCH_HEAD")
  const head = commit(seed, "review fix")
  git(seed, "push", "origin", "feature")
  git(clone, "fetch", "origin", "feature")
  git(clone, "reset", "--hard", ran)
  git(seed, "push", "origin", "--delete", "feature")
  git(clone, "fetch", "--prune", "origin")
  expect(await unsavedWorkIn(runner, { cwd: clone, heads: [] })).toBe("commits not on GitHub on feature")
  expect(await unsavedWorkIn(runner, { cwd: clone, heads: [head] })).toBeNull()
})

test("a shallow clone whose fetch cut the history under its branch reads deeper before calling it unsaved", async () => {
  const { remote, seed } = published()
  const clone = join(temp("tend-clone-"), "checkout")
  git(temp("tend-at-"), "clone", "--depth=1", `file://${remote}`, clone)
  commit(seed, "two")
  git(seed, "push", "origin", "main")
  git(clone, "fetch", "--depth=1", "origin", "main")
  git(clone, "update-ref", "refs/remotes/origin/main", "FETCH_HEAD")
  expect(await unsavedWorkIn(runner, { cwd: clone, heads: [] })).toBeNull()
})

test("a clone git cannot read is unsaved, in the same words whatever git said", async () => {
  const missing = join(temp("tend-gone-"), "nowhere")
  expect(await unsavedWorkIn(runner, { cwd: missing, heads: [] })).toBe("a clone Tend could not read")
})

test("a commit on top of what GitHub holds is unsaved", async () => {
  const { remote } = published()
  const clone = join(temp("tend-clone-"), "checkout")
  git(remote, "clone", remote, clone)
  commit(clone, "local")
  expect(await unsavedWorkIn(runner, { cwd: clone, heads: [] })).toBe("commits not on GitHub on main")
})
