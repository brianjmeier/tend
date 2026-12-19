import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { guidance, shipped } from "../guidance"
import type { Io, Ran } from "./cut"

const registry = await shipped()
const ok = (stdout: string): Ran => ({ code: 0, stdout, stderr: "" })
const refused = (stderr: string): Ran => ({ code: 1, stdout: "", stderr })
const json = (body: unknown) => ok(JSON.stringify(body))
export const pins = {
  "packages/world/src/install.ts": (v: string) => `export const VERSION_PIN = "${v}"\n`,
  "native/shell/Cargo.toml": (v: string) => `[package]\nname = "tend-window"\nversion = "${v}"\n`,
  "native/shell/Cargo.lock": (v: string) => `[[package]]\nname = "tend-window"\nversion = "${v}"\n`,
}
export const released = "apps/daemon/src/launched-with/released.json"
export const pr = "https://github.com/owner/tend/pull/42"
export const release = "https://github.com/owner/tend/releases/tag/v0.0.12"
export const runUrl = (id: string) => `https://github.com/owner/tend/actions/runs/${id}`
export const minute = 60_000
export type Scenario = "ordinary" | "unchanged" | "publishing" | "spent" | "untagged" | "tried" | "stale" | "queued" | "ci failed" | "ci pending" | "not mergeable" | "missing merge" | "desktop failed" | "flaky" | "still flaky" | "tooling changed" | "tag rejected" | "publish failed" | "other tag" | "publish pending"

const github = (scenario: Scenario, landed: string, minutes: number, [resource, action, id, ...args]: string[]): Ran => {
  if (resource === "release" && action === "view") return ok(id === "v0.0.12" ? release : "v0.0.11")
  if (resource === "pr" && action === "create") return ok(pr)
  if (resource === "pr" && action === "merge") return scenario === "not mergeable" ? refused("GraphQL: not mergeable") : ok("")
  if (resource === "pr" && action === "view") return scenario === "missing merge" ? refused("HTTP 502") : ok(landed)
  if (resource === "workflow" && action === "run") return ok("")
  if (resource === "run" && action === "rerun") return ok("")
  if (resource === "run" && action === "list") {
    if (args.includes("workflow_run")) {
      const status = scenario === "publishing" ? "in_progress" : "completed"
      const older = { databaseId: 999, url: runUrl("999"), displayTitle: "v0.0.11", status }
      const current = { databaseId: 222, url: runUrl("222"), displayTitle: "v0.0.12", status }
      return json(scenario === "other tag" ? [older] : [current, older])
    }
    if (scenario === "queued" && minutes < 2) return json([])
    const databaseId = args.includes("pull_request") ? 333 : 111
    return json([{ databaseId, url: runUrl(String(databaseId)) }])
  }
  if (resource !== "run" || action !== "view" || !id) throw new Error(`Unknown GitHub operation: ${resource} ${action}`)
  const url = runUrl(id)
  const failed = (attempt: number, ...names: string[]) => json({ attempt, status: "completed", conclusion: "failure", url, jobs: names.map((name) => ({ name, conclusion: "failure", url: `${url}/job/${name.length}` })) })
  const pending = json({ attempt: 1, status: "in_progress", conclusion: "", url, jobs: [] })
  const phone = "iPhone · in-place upgrade"
  if (id === "333") {
    if (scenario === "ci failed") return failed(1, "Suite")
    if (scenario === "ci pending" || (scenario === "queued" && minutes < 3)) return pending
  }
  if (id === "111") {
    if (scenario === "desktop failed") return failed(1, "Desktop · fedora-43 · linux-x64", phone, "Upgrade gate")
    if (scenario === "still flaky" || (scenario === "flaky" && minutes < 2)) return failed(minutes + 1, phone, "Upgrade gate")
  }
  if (id === "222") {
    if (scenario === "publish pending") return pending
    if (scenario === "publish failed") return minutes === 0 ? failed(1, phone) : failed(2, "Sign desktop")
  }
  return json({ attempt: id === "111" && scenario === "flaky" ? 3 : 1, status: "completed", conclusion: "success", jobs: [], url })
}

export const checkout = (scenario: Scenario) => {
  const root = mkdtempSync(join(tmpdir(), "tend-cut-"))
  const clean = () => rmSync(root, { recursive: true })
  const cwd = join(root, "work")
  const origin = join(root, "origin.git")
  const run = (args: readonly string[]): Ran => {
    const result = Bun.spawnSync(["git", ...args], { cwd, env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" } })
    return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() }
  }
  const git = (...args: string[]) => {
    const result = run(args)
    if (result.code !== 0) throw new Error(result.stderr)
    return result.stdout.trim()
  }
  const remote = (...args: string[]) => git("--git-dir", origin, ...args)
  const files = {
    read: (path: string) => readFileSync(join(cwd, path), "utf8"),
    write: (path: string, text: string) => {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), text)
    },
  }
  try {
    mkdirSync(cwd)
    git("init", "-q", "-b", "main")
    git("init", "-q", "--bare", "-b", "main", origin)
    git("remote", "add", "origin", origin)
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.invalid")
    const commit = (title: string) => {
      git("add", ".")
      git("commit", "--allow-empty", "-qm", title)
      return git("rev-parse", "HEAD")
    }
    const pin = (version: string) => {
      for (const [path, text] of Object.entries(pins)) files.write(path, text(version))
      files.write(released, guidance(registry, ["released", version]) + "\n")
    }
    pin("0.0.11")
    const published = commit("Published")
    git("tag", "v0.0.11")
    git("tag", "local/v0.0.40")
    if (scenario === "spent" || scenario === "untagged") pin("0.0.12")
    const main = scenario === "unchanged" ? published : commit("New work")
    if (scenario === "spent") git("tag", "v0.0.12")
    git("push", "--tags", "origin", "main")
    const branch = "codex/public/release-0.0.12"
    if (scenario === "stale") git("checkout", "--detach", published)
    pin("0.0.12")
    const landed = commit("Release")
    if (scenario === "tried" || scenario === "stale") git("push", "origin", `HEAD:refs/heads/${branch}`)
    const advance = () => {
      git("checkout", "--detach", landed)
      if (scenario === "tooling changed") files.write(".github/workflows/update.yml", "name: Changed\n")
      const tip = commit("Later work")
      git("push", "origin", "HEAD:main")
      if (scenario === "tag rejected") remote("config", "receive.hideRefs", "refs/tags/v0.0.12")
      return tip
    }
    git("checkout", "--detach", main)
    const summaries: string[] = []
    const outputs: Record<string, string> = {}
    let now = 0
    const io: Io = {
      files,
      run: async ([program, ...args]) => {
        if (program === "git") return run(args)
        if (program === "gh") return github(scenario, landed, now / minute, args)
        if (program === "bun" && args[0] === "tooling/guidance.ts") return ok(guidance(registry, args.slice(1)) + "\n")
        throw new Error(`Unexpected program ${program}`)
      },
      clock: { now: () => now, pause: async (ms) => { now += ms } },
      report: { summary: (line) => summaries.push(line), output: (key, value) => { outputs[key] = value } },
    }
    const cut = { version: "0.0.12", branch, main, head: landed, pr }
    return { io, cut, advance, landed, outputs, remote, elapsed: () => now, summary: () => summaries.join("\n"), [Symbol.dispose]: clean }
  } catch (error) {
    clean()
    throw error
  }
}
