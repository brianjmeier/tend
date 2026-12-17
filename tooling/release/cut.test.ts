import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { bump, land, watch, type Cut, type Io, type Ran, type Setup } from "./cut"

type Step = readonly [readonly string[], Ran]

const ok = (stdout: string): Ran => ({ code: 0, stdout, stderr: "" })
const MAIN = "1".repeat(40)
const HEAD = "2".repeat(40)
const LANDED = "3".repeat(40)
const MOVED = "4".repeat(40)
const OLD = "5".repeat(40)
const DIST = "owner/tend"
const BRANCH = "codex/public/release-0.0.12"
const SUBJECT = "Release Tend 0.0.12 and record what its Tendies read"
const RUN = "111"
const RUN_URL = "https://github.com/owner/tend/actions/runs/111"
const TRUSTED = "222"
const TRUSTED_URL = "https://github.com/owner/tend/actions/runs/222"
const setup: Setup = { distribution: DIST, author: { name: "Release Author", email: "author@example.com" } }
const cut: Cut = { version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, run: RUN }

const PIN_FILES = {
  "packages/world/src/install.ts": (v: string) => `export const VERSION_PIN = "${v}"\n`,
  "native/shell/Cargo.toml": (v: string) => `[package]\nname = "tend-window"\nversion = "${v}"\n`,
  "native/shell/Cargo.lock": (v: string) => `[[package]]\nname = "tend-window"\nversion = "${v}"\n`,
}
const RELEASED = "apps/daemon/src/launched-with/released.json"

const fake = (steps: readonly Step[], pinned: string) => {
  const calls: string[][] = []
  const files = new Map<string, string>(Object.entries(PIN_FILES).map(([path, text]) => [path, text(pinned)]))
  files.set(RELEASED, `{ "release": "${pinned}" }\n`)
  const summaries: string[] = []
  const outputs: Record<string, string> = {}
  let now = 0
  let at = 0
  const io: Io = {
    run: async (argv) => {
      calls.push([...argv])
      const next = steps[at]
      if (next === undefined || next[0].join(" ") !== argv.join(" ")) throw new Error(`unexpected ${argv.join(" ")}, expected ${next?.[0].join(" ") ?? "nothing"}`)
      at += 1
      return next[1]
    },
    files: {
      read: (path) => {
        const text = files.get(path)
        if (text === undefined) throw new Error(`no file ${path}`)
        return text
      },
      write: (path, text) => { files.set(path, text) },
    },
    clock: { now: () => now, pause: async (ms) => { now += ms } },
    report: { summary: (text) => { summaries.push(text) }, output: (key, value) => { outputs[key] = value } },
  }
  return { io, calls, files, summaries, outputs, expected: steps.map(([argv]) => [...argv]), elapsed: () => now }
}

const decide: readonly Step[] = [
  [["git", "fetch", "--tags", "origin", "main"], ok("")],
  [["git", "rev-parse", "refs/remotes/origin/main"], ok(`${MAIN}\n`)],
  [["gh", "release", "view", "--repo", DIST, "--json", "tagName", "--jq", ".tagName"], ok("v0.0.8\n")],
  [["git", "rev-list", "--count", `refs/tags/v0.0.8..${MAIN}`], ok("5\n")],
  [["git", "tag", "--list", "v*"], ok("v0.0.10\nv0.0.11\nv0.0.8\nv0.0.9\nlocal/v0.0.40\n")],
]
const noBranch: Step = [["git", "ls-remote", "--heads", "origin", `refs/heads/${BRANCH}`], ok("")]
const triedBranch: readonly Step[] = [
  [["git", "ls-remote", "--heads", "origin", `refs/heads/${BRANCH}`], ok(`${OLD}\trefs/heads/${BRANCH}\n`)],
  [["git", "fetch", "origin", `refs/heads/${BRANCH}`], ok("")],
  [["git", "rev-parse", `${OLD}^`], ok(`${MAIN}\n`)],
]
const commit: readonly Step[] = [
  [["git", "checkout", "-B", BRANCH, MAIN], ok("")],
  [["bun", "tooling/guidance.ts", "released", "0.0.12"], ok(`{ "release": "0.0.12" }\n`)],
  [["git", "add", "--", "packages/world/src/install.ts", "native/shell/Cargo.toml", "native/shell/Cargo.lock", RELEASED], ok("")],
  [["git", "-c", "user.name=Release Author", "-c", "user.email=author@example.com", "commit", "--quiet", "-m", SUBJECT], ok("")],
  [["git", "rev-parse", "HEAD"], ok(`${HEAD}\n`)],
  [["git", "push", "origin", `HEAD:refs/heads/${BRANCH}`], ok("")],
  [["gh", "workflow", "run", "update.yml", "--ref", BRANCH], ok("")],
  [["gh", "run", "list", "--workflow", "update.yml", "--branch", BRANCH, "--commit", HEAD, "--event", "workflow_dispatch", "--json", "databaseId,url", "--limit", "1"], ok("[]")],
  [["gh", "run", "list", "--workflow", "update.yml", "--branch", BRANCH, "--commit", HEAD, "--event", "workflow_dispatch", "--json", "databaseId,url", "--limit", "1"], ok(JSON.stringify([{ databaseId: 111, url: RUN_URL }]))],
]

type Job = { readonly name: string; readonly conclusion: string }
const view = (id: string, url: string, attempt: number, status: string, conclusion: string, jobs: readonly Job[]): Step =>
  [["gh", "run", "view", id, "--json", "attempt,status,conclusion,url,jobs"], ok(JSON.stringify({ attempt, status, conclusion, url, jobs: jobs.map((one) => ({ ...one, url: `${url}/job/${one.name.length}` })) }))]
const passed = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "success", [{ name: "iPhone · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "success" }])
const flaked = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "failure", [{ name: "iPhone · in-place upgrade", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "failure" }, { name: "Verify source and sign eligible phones", conclusion: "skipped" }])
const rerun = (id: string): Step => [["gh", "run", "rerun", id, "--failed"], ok("")]
const mainAt = (sha: string): Step => [["git", "ls-remote", "origin", "refs/heads/main"], ok(`${sha}\trefs/heads/main\n`)]
const checks = (code: number, list: readonly { readonly name: string; readonly bucket: string }[]): Step =>
  [["gh", "pr", "checks", "42", "--json", "name,bucket,link"], { code, stdout: JSON.stringify(list.map((one) => ({ ...one, link: `https://github.com/owner/tend/checks/${one.name}` }))), stderr: "" }]
const opened: Step = [["gh", "pr", "create", "--base", "main", "--head", BRANCH, "--title", SUBJECT, "--body", `The cut release workflow pinned Tend 0.0.12 on main ${MAIN}, and its rehearsal passed: ${RUN_URL}`], ok("https://github.com/owner/tend/pull/42\n")]
const merged: readonly Step[] = [
  [["gh", "pr", "merge", "42", "--rebase", "--match-head-commit", HEAD], ok("")],
  [["git", "fetch", "origin", "main"], ok("")],
  [["git", "rev-parse", "refs/remotes/origin/main"], ok(`${LANDED}\n`)],
]
const sameTree: Step = [["git", "rev-parse", `${LANDED}^{tree}`, `${HEAD}^{tree}`], ok("aaaa\naaaa\n")]
const tagged: readonly Step[] = [
  [["git", "-c", "user.name=Release Author", "-c", "user.email=author@example.com", "tag", "-a", "v0.0.12", LANDED, "-m", "Tend 0.0.12"], ok("")],
  [["git", "push", "origin", "refs/tags/v0.0.12"], ok("")],
]
const landing: readonly Step[] = [
  mainAt(MAIN),
  opened,
  [["gh", "pr", "checks", "42", "--json", "name,bucket,link"], { code: 1, stdout: "", stderr: "no checks reported on the 'codex/public/release-0.0.12' branch\n" }],
  checks(8, [{ name: "Types and boundaries", bucket: "pass" }, { name: "Suite", bucket: "pending" }]),
  checks(0, [{ name: "Types and boundaries", bucket: "pass" }, { name: "Suite", bucket: "pass" }, { name: "Mac", bucket: "skipping" }]),
  mainAt(MAIN),
  ...merged,
  sameTree,
  ...tagged,
]
const trustedRun: Step = [["gh", "run", "list", "--workflow", "update.yml", "--event", "workflow_run", "--commit", LANDED, "--json", "databaseId,url", "--limit", "1"], ok(JSON.stringify([{ databaseId: 222, url: TRUSTED_URL }]))]

test("a main with no commits since the published release stops before touching any branch", async () => {
  const steps: Step[] = [...decide.slice(0, 3), [["git", "rev-list", "--count", `refs/tags/v0.0.8..${MAIN}`], ok("0\n")]]
  const held = fake(steps, "0.0.8")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: "nothing new since v0.0.8" })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "stopped" })
  expect(held.summaries.join("\n")).toContain("nothing new since v0.0.8")
})

test("a scheduled run finds this main's release branch already tried and stops without deleting it", async () => {
  const held = fake([...decide, ...triedBranch], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: `${BRANCH} was already tried on main ${MAIN}; run Cut a release by hand with retry to delete it and cut again` })
  expect(held.calls).toEqual(held.expected)
  expect(held.files.get("packages/world/src/install.ts")).toBe(PIN_FILES["packages/world/src/install.ts"]("0.0.11"))
})

test("a retry deletes the tried branch, pins the next patch past the highest tag, records what its Tendies read and starts the rehearsal", async () => {
  const held = fake([...decide, ...triedBranch, [["git", "push", "origin", "--delete", BRANCH], ok("")], ...commit], "0.0.11")
  expect(await bump(held.io, setup, "retry")).toEqual({ kind: "gating", ...cut })
  expect(held.calls).toEqual(held.expected)
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.12"))
  expect(held.files.get(RELEASED)).toBe(`{ "release": "0.0.12" }\n`)
  expect(held.outputs).toEqual({ state: "gating", version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, run: RUN })
})

test("a release branch left from an older main is replaced even by a scheduled run", async () => {
  const stale: Step[] = [triedBranch[0]!, triedBranch[1]!, [["git", "rev-parse", `${OLD}^`], ok(`${MOVED}\n`)], [["git", "push", "origin", "--delete", BRANCH], ok("")]]
  const held = fake([...decide, ...stale, ...commit], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "gating", ...cut })
  expect(held.calls).toEqual(held.expected)
})

test("a main that already pins the next version without its tag stops and says to tag it by hand", async () => {
  const held = fake([...decide, noBranch, commit[0]!], "0.0.12")
  const result = await bump(held.io, setup, "first")
  expect(result).toEqual({ kind: "stopped", why: "main already pins 0.0.12 without a v0.0.12 tag: an earlier cut landed it, so tag main by hand as docs/releasing.md says" })
  expect(held.calls).toEqual(held.expected)
})

test("a rehearsal failure outside the flaky phone jobs stops with no PR and no tag, naming the jobs and the run", async () => {
  const held = fake([view(RUN, RUN_URL, 1, "in_progress", "", []), view(RUN, RUN_URL, 1, "completed", "failure", [{ name: "Desktop · fedora-43 · linux-x64", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "failure" }, { name: "Upgrade gate", conclusion: "failure" }])], "0.0.11")
  const result = await land(held.io, setup, cut)
  expect(result.kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  const summary = held.summaries.join("\n")
  for (const part of ["Desktop · fedora-43 · linux-x64", "iPad · in-place upgrade", RUN_URL, BRANCH, "Nothing was released"]) expect(summary).toContain(part)
  expect(held.outputs).toEqual({ state: "failed" })
})

test("flaky phone upgrades are rerun until they pass, then the cut lands and tags", async () => {
  const held = fake([flaked(RUN, RUN_URL, 1), rerun(RUN), view(RUN, RUN_URL, 1, "completed", "failure", []), view(RUN, RUN_URL, 2, "in_progress", "", []), flaked(RUN, RUN_URL, 2), rerun(RUN), passed(RUN, RUN_URL, 3), ...landing], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "tagged", version: "0.0.12", sha: LANDED })
})

test("flaky phone upgrades that still fail after two reruns fail the cut", async () => {
  const held = fake([flaked(RUN, RUN_URL, 1), rerun(RUN), flaked(RUN, RUN_URL, 2), rerun(RUN), flaked(RUN, RUN_URL, 3)], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summaries.join("\n")).toContain("iPhone · in-place upgrade")
})

test("main moving during the rehearsal stops before a PR, since the gate tested this exact tree", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MOVED)], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "stopped", why: "main moved during the cut; the next run cuts again" })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "stopped" })
})

test("main moving while the PR's checks ran stops before the merge", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, checks(0, [{ name: "Suite", bucket: "pass" }]), mainAt(MOVED)], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "stopped", why: "main moved during the cut; the next run cuts again" })
  expect(held.calls).toEqual(held.expected)
})

test("a failing PR check stops before the merge and names the check", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, checks(1, [{ name: "Suite", bucket: "fail" }, { name: "Types and boundaries", bucket: "pass" }])], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summaries.join("\n")).toContain("https://github.com/owner/tend/checks/Suite")
})

test("a merged tree that differs from the tested head stops before the tag", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, checks(0, [{ name: "Suite", bucket: "pass" }]), mainAt(MAIN), ...merged, [["git", "rev-parse", `${LANDED}^{tree}`, `${HEAD}^{tree}`], ok("aaaa\nbbbb\n")]], "0.0.11")
  const result = await land(held.io, setup, cut)
  expect(result).toEqual({ kind: "failed", why: `main ${LANDED} does not hold the tree tested at ${HEAD}; no tag was pushed` })
  expect(held.calls).toEqual(held.expected)
})

test("the happy path bumps, gates, lands, tags and watches the trusted release in the order of calls", async () => {
  const held = fake([...decide, noBranch, ...commit, passed(RUN, RUN_URL, 1), ...landing, trustedRun, view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", []), passed(TRUSTED, TRUSTED_URL, 1), [["gh", "release", "view", "v0.0.12", "--repo", DIST, "--json", "url", "--jq", ".url"], ok("https://github.com/owner/tend/releases/tag/v0.0.12\n")]], "0.0.11")
  const started = await bump(held.io, setup, "first")
  expect(started).toEqual({ kind: "gating", ...cut })
  const landed = await land(held.io, setup, cut)
  expect(landed).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).toEqual({ kind: "released", url: "https://github.com/owner/tend/releases/tag/v0.0.12" })
  expect(held.calls).toEqual(held.expected)
  expect(held.summaries.at(-1)).toContain("https://github.com/owner/tend/releases/tag/v0.0.12")
})

test("the trusted run reruns flaky phone jobs, and a failure that remains names the spent tag", async () => {
  const held = fake([trustedRun, flaked(TRUSTED, TRUSTED_URL, 1), rerun(TRUSTED), view(TRUSTED, TRUSTED_URL, 2, "completed", "failure", [{ name: "Sign desktop", conclusion: "failure" }])], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  const summary = held.summaries.join("\n")
  for (const part of ["Sign desktop", TRUSTED_URL, "v0.0.12 is spent"]) expect(summary).toContain(part)
})

test("a tag whose trusted run never starts fails after waiting, without spinning forever", async () => {
  const none: Step = [trustedRun[0], ok("[]")]
  const held = fake(Array.from({ length: 31 }, () => none), "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.elapsed()).toBe(30 * 60_000)
})

test("the cut workflow runs daily or by hand on main, one at a time, with the release token only where it acts", async () => {
  const text = await Bun.file(resolve(import.meta.dir, "../../.github/workflows/cut-release.yml")).text()
  const flow = Bun.YAML.parse(text) as { on: Record<string, unknown>; permissions: unknown; concurrency: { "cancel-in-progress": boolean }; jobs: Record<string, { if: string; needs?: string[]; steps: { run?: string }[] }> }
  expect(Object.keys(flow.on).sort()).toEqual(["schedule", "workflow_dispatch"])
  expect(flow.permissions).toEqual({})
  expect(flow.concurrency["cancel-in-progress"]).toBe(false)
  expect(flow.jobs.bump!.if).toBe("github.ref == 'refs/heads/main'")
  expect(flow.jobs.bump!.steps[0]!.run).toContain("RELEASE_TOKEN")
  expect(Object.entries(flow.jobs).map(([name, job]) => [name, job.needs ?? [], job.steps.at(-1)!.run])).toEqual([
    ["bump", [], "bun tooling/release/cut.ts bump"],
    ["land", ["bump"], "bun tooling/release/cut.ts land"],
    ["watch", ["land"], "bun tooling/release/cut.ts watch"],
  ])
  for (const [, uses] of text.matchAll(/uses: (\S+)/g)) expect(uses).toMatch(/@[a-f0-9]{40}$/)
  expect(text).not.toMatch(/github\.token|GITHUB_TOKEN|pull_request_target/)
})
