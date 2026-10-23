import { afterEach, expect, test } from "bun:test"
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const temps: string[] = []
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }) })

const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
  if (run.exitCode !== 0) throw new Error(run.stderr.toString())
  return run.stdout.toString()
}

const setup = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-link-carried-")))
  temps.push(root)
  const slot = join(root, "tend-state", "carried", "pantry", "setup")
  const home = join(root, "home")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  cpSync(join(import.meta.dir, "scripts", "link-carried-setup.sh"), join(slot, "tend", "scripts", "link-carried-setup.sh"))
  for (const path of ["pi/agent/AGENTS.md", "pi/agent/skills/own/SKILL.md", "pi/tools/ff", "claude-code/CLAUDE.md", "claude-code/.claude/skills/mine/SKILL.md"]) {
    mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), `carried ${path}`)
  }
  mkdirSync(home, { recursive: true })
  const run = () => Bun.spawnSync(["/bin/sh", "tend/scripts/link-carried-setup.sh"], { cwd: slot, env: { PATH: "/usr/bin:/bin", HOME: home, TEND_CARRY_SLOT: slot }, stdout: "pipe", stderr: "pipe" })
  return { root, slot, home, run }
}

const checkout = (root: string) => {
  const repo = join(root, "dev", "ai-sharing")
  mkdirSync(join(repo, "brian-setup", "pi", "agent", "skills", "own"), { recursive: true })
  writeFileSync(join(repo, "brian-setup", "pi", "agent", "AGENTS.md"), "shared agents")
  writeFileSync(join(repo, "brian-setup", "pi", "agent", "skills", "own", "SKILL.md"), "shared skill")
  git(repo, "init", "-q")
  git(repo, "add", ".")
  git(repo, "commit", "-qm", "setup")
  return repo
}

test("a ~/.pi that links into a git checkout is left alone: no tracked file moves or becomes a link, and the step fails naming the checkout", () => {
  const { root, home, run } = setup()
  const repo = checkout(root)
  symlinkSync(join(repo, "brian-setup", "pi"), join(home, ".pi"))

  const result = run()
  const tracked = join(repo, "brian-setup", "pi", "agent", "AGENTS.md")
  expect(lstatSync(tracked).isSymbolicLink()).toBe(false)
  expect(readFileSync(tracked, "utf8")).toBe("shared agents")
  expect(lstatSync(join(repo, "brian-setup", "pi", "agent", "skills")).isSymbolicLink()).toBe(false)
  expect(lstatSync(join(repo, "brian-setup", "pi", "tools"), { throwIfNoEntry: false })).toBeUndefined()
  expect(git(repo, "status", "--porcelain")).toBe("")
  expect(readlinkSync(join(home, ".pi"))).toBe(join(repo, "brian-setup", "pi"))
  expect(result.exitCode).not.toBe(0)
  expect(result.stderr.toString()).toBe(`~/.pi is inside the git checkout ${repo}; Tend leaves it alone. Point ~/.pi at a plain folder to use the carried setup.\n`)
  expect(lstatSync(join(home, ".local", "state", "tend", "pre-carry"), { throwIfNoEntry: false })).toBeUndefined()
  expect(readlinkSync(join(home, ".claude", "CLAUDE.md"))).toBe(join(root, "tend-state", "carried", "pantry", "setup", "claude-code", "CLAUDE.md"))
})

test("a plain ~/.pi folder that is itself a git checkout is refused entry by entry, one line each, and nothing in it moves", () => {
  const { root, home, run } = setup()
  mkdirSync(join(home, ".pi", "agent"), { recursive: true })
  writeFileSync(join(home, ".pi", "agent", "AGENTS.md"), "versioned")
  git(join(home, ".pi"), "init", "-q")
  git(join(home, ".pi"), "add", ".")
  git(join(home, ".pi"), "commit", "-qm", "pi")

  const result = run()
  expect(readFileSync(join(home, ".pi", "agent", "AGENTS.md"), "utf8")).toBe("versioned")
  expect(lstatSync(join(home, ".pi", "agent", "AGENTS.md")).isSymbolicLink()).toBe(false)
  expect(git(join(home, ".pi"), "status", "--porcelain")).toBe("")
  expect(result.exitCode).not.toBe(0)
  const lines = result.stderr.toString().trim().split("\n")
  expect(lines).toContain("~/.pi/agent/AGENTS.md is inside the git checkout ~/.pi; Tend leaves it alone. Point ~/.pi at a plain folder to use the carried setup.")
  expect(lines).toContain("~/.pi/tools is inside the git checkout ~/.pi; Tend leaves it alone. Point ~/.pi at a plain folder to use the carried setup.")
  expect(readlinkSync(join(home, ".claude", "skills", "mine"))).toBe(join(root, "tend-state", "carried", "pantry", "setup", "claude-code", ".claude", "skills", "mine"))
})

test("a plain ~/.pi and ~/.claude are linked to the carried setup as before", () => {
  const { slot, home, run } = setup()
  mkdirSync(join(home, ".pi", "agent"), { recursive: true })
  mkdirSync(join(home, ".claude"), { recursive: true })

  const result = run()
  expect(result.stderr.toString()).toBe("")
  expect(result.exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "AGENTS.md"))).toBe(join(slot, "pi", "agent", "AGENTS.md"))
  expect(readlinkSync(join(home, ".pi", "agent", "skills"))).toBe(join(slot, "pi", "agent", "skills"))
  expect(readlinkSync(join(home, ".pi", "tools"))).toBe(join(slot, "pi", "tools"))
  expect(readlinkSync(join(home, ".claude", "CLAUDE.md"))).toBe(join(slot, "claude-code", "CLAUDE.md"))
  expect(readlinkSync(join(home, ".claude", "skills", "mine"))).toBe(join(slot, "claude-code", ".claude", "skills", "mine"))
  expect(readlinkSync(join(home, ".claude", "skills", "own"))).toBe(join(slot, "pi", "agent", "skills", "own"))
})

test("a ~/.claude that links into a git checkout is left alone while ~/.pi is still linked", () => {
  const { root, slot, home, run } = setup()
  const repo = join(root, "dotfiles")
  mkdirSync(join(repo, "claude", "skills"), { recursive: true })
  writeFileSync(join(repo, "claude", "CLAUDE.md"), "mine")
  git(repo, "init", "-q")
  git(repo, "add", ".")
  git(repo, "commit", "-qm", "claude")
  symlinkSync(join(repo, "claude"), join(home, ".claude"))

  const result = run()
  expect(git(repo, "status", "--porcelain")).toBe("")
  expect(readFileSync(join(repo, "claude", "CLAUDE.md"), "utf8")).toBe("mine")
  expect(result.exitCode).not.toBe(0)
  expect(result.stderr.toString()).toBe(`~/.claude is inside the git checkout ${repo}; Tend leaves it alone. Point ~/.claude at a plain folder to use the carried setup.\n`)
  expect(readlinkSync(join(home, ".pi", "agent", "AGENTS.md"))).toBe(join(slot, "pi", "agent", "AGENTS.md"))
})
