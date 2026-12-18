import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { BUDGET_MINUTES, bump, land, watch, type Cut, type Io, type Ran, type Setup } from "./cut"

type Step = readonly [readonly string[], Ran]

const ok = (stdout: string): Ran => ({ code: 0, stdout, stderr: "" })
const refused = (stderr: string): Ran => ({ code: 1, stdout: "", stderr })
const MINUTE = 60_000
const MAIN = "1".repeat(40)
const HEAD = "2".repeat(40)
const LANDED = "3".repeat(40)
const MOVED = "4".repeat(40)
const OLD = "5".repeat(40)
const DIST = "owner/tend"
const branchOf = (version: string): string => `codex/public/release-${version}`
const subjectOf = (version: string): string => `Release Tend ${version} and record what its Tendies read`
const BRANCH = branchOf("0.0.12")
const REHEARSAL = "codex/public/rehearse-0.0.12"
const RUN = "111"
const RUN_URL = "https://github.com/owner/tend/actions/runs/111"
const CI = "333"
const CI_URL = "https://github.com/owner/tend/actions/runs/333"
const TRUSTED = "222"
const TRUSTED_URL = "https://github.com/owner/tend/actions/runs/222"
const PR_URL = "https://github.com/owner/tend/pull/42"
const RELEASE_URL = "https://github.com/owner/tend/releases/tag/v0.0.12"
const setup: Setup = { distribution: DIST, author: { name: "Release Author", email: "author@example.com" } }
const cut: Cut = { version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, pr: PR_URL }
const AUTHOR = ["-c", "user.name=Release Author", "-c", "user.email=author@example.com"]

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
  return { io, calls, files, summaries, outputs, expected: steps.map(([argv]) => [...argv]), elapsed: () => now, summary: () => summaries.join("\n") }
}

const decide = (tags: string): Step[] => [
  [["git", "fetch", "--tags", "origin", "main"], ok("")],
  [["git", "rev-parse", "refs/remotes/origin/main"], ok(`${MAIN}\n`)],
  [["gh", "release", "view", "--repo", DIST, "--json", "tagName", "--jq", ".tagName"], ok("v0.0.11\n")],
  [["git", "rev-list", "--count", `refs/tags/v0.0.11..${MAIN}`], ok("5\n")],
  releases("completed"),
  [["git", "tag", "--list", "v*"], ok(tags)],
  [["git", "checkout", "--quiet", "--detach", MAIN], ok("")],
]
const releases = (status: string): Step => [["gh", "run", "list", "--workflow", "update.yml", "--event", "workflow_run", "--json", "status,url", "--limit", "20"], ok(JSON.stringify([{ status, url: TRUSTED_URL }]))]
const TAGS = "v0.0.10\nv0.0.11\nv0.0.8\nv0.0.9\nlocal/v0.0.40\n"
const noBranch = (version: string): Step => [["git", "ls-remote", "--heads", "origin", `refs/heads/${branchOf(version)}`], ok("")]
const triedBranch = (parent: string): Step[] => [
  [["git", "ls-remote", "--heads", "origin", `refs/heads/${BRANCH}`], ok(`${OLD}\trefs/heads/${BRANCH}\n`)],
  [["git", "fetch", "origin", `refs/heads/${BRANCH}`], ok("")],
  [["git", "rev-parse", `${OLD}^`], ok(`${parent}\n`)],
]
const deleted = (version: string): Step => [["git", "push", "origin", "--delete", branchOf(version)], ok("")]
const commit = (version: string): Step[] => [
  [["git", "checkout", "-B", branchOf(version), MAIN], ok("")],
  [["bun", "tooling/guidance.ts", "released", version], ok(`{ "release": "${version}" }\n`)],
  [["git", "add", "--", "packages/world/src/install.ts", "native/shell/Cargo.toml", "native/shell/Cargo.lock", RELEASED], ok("")],
  [["git", ...AUTHOR, "commit", "--quiet", "-m", subjectOf(version)], ok("")],
  [["git", "rev-parse", "HEAD"], ok(`${HEAD}\n`)],
  [["git", "push", "origin", `HEAD:refs/heads/${branchOf(version)}`], ok("")],
  [["gh", "pr", "create", "--base", "main", "--head", branchOf(version), "--title", subjectOf(version), "--body", `The cut release workflow pinned Tend ${version} on main ${MAIN}. Once CI passes it lands like any pull request, then the cut rehearses the commit it lands as and tags that commit.`], ok(`${PR_URL}\n`)],
]

type Job = { readonly name: string; readonly conclusion: string }
const view = (id: string, url: string, attempt: number, status: string, conclusion: string, jobs: readonly Job[]): Step =>
  [["gh", "run", "view", id, "--json", "attempt,status,conclusion,url,jobs"], ok(JSON.stringify({ attempt, status, conclusion, url, jobs: jobs.map((one) => ({ ...one, url: `${url}/job/${one.name.length}` })) }))]
const passed = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "success", [{ name: "iPhone · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "success" }])
const flaked = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "failure", [{ name: "iPhone · in-place upgrade", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "failure" }, { name: "Verify source and sign eligible phones", conclusion: "skipped" }])
const rerun = (id: string): Step => [["gh", "run", "rerun", id, "--failed"], ok("")]
const ciList: readonly string[] = ["gh", "run", "list", "--workflow", "ci.yml", "--commit", HEAD, "--event", "pull_request", "--json", "databaseId,url", "--limit", "1"]
const ciFound: Step = [ciList, ok(JSON.stringify([{ databaseId: 333, url: CI_URL }]))]
const ciPassed: Step[] = [ciFound, passed(CI, CI_URL, 1)]
const mergeArgs = ["gh", "pr", "merge", PR_URL, "--rebase", "--match-head-commit", HEAD]
const merged: Step[] = [[mergeArgs, ok("")], [["gh", "pr", "view", PR_URL, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"], ok(`${LANDED}\n`)]]
const rehearsalList: readonly string[] = ["gh", "run", "list", "--workflow", "update.yml", "--branch", REHEARSAL, "--commit", LANDED, "--event", "workflow_dispatch", "--json", "databaseId,url", "--limit", "1"]
const rehearsing: Step[] = [
  [["git", "fetch", "origin", "main"], ok("")],
  [["git", "push", "origin", `${LANDED}:refs/heads/${REHEARSAL}`], ok("")],
  [["gh", "workflow", "run", "update.yml", "--ref", REHEARSAL], ok("")],
  [rehearsalList, ok("[]")],
  [rehearsalList, ok(JSON.stringify([{ databaseId: 111, url: RUN_URL }]))],
]
const rehearsalDeleted: Step = [["git", "push", "origin", "--delete", REHEARSAL], ok("")]
const tagCreated: Step = [["git", ...AUTHOR, "tag", "-a", "v0.0.12", LANDED, "-m", "Tend 0.0.12"], ok("")]
const tagPush: readonly string[] = ["git", "push", "origin", "refs/tags/v0.0.12"]
const throughRehearsal: Step[] = [[ciList, ok("[]")], ciFound, view(CI, CI_URL, 1, "in_progress", "", []), passed(CI, CI_URL, 1), ...merged, ...rehearsing]
const toolingDiff: readonly string[] = ["git", "diff", "--quiet", LANDED, "refs/remotes/origin/main", "--", ".github/workflows/update.yml", ".github/workflows/ci.yml", ".github/workflows/phone-beta.yml", "tooling/release"]
const tagging: Step[] = [[["git", "fetch", "origin", "main"], ok("")], [toolingDiff, ok("")], rehearsalDeleted, tagCreated, [tagPush, ok("")]]
const landing: Step[] = [...throughRehearsal, passed(RUN, RUN_URL, 1), ...tagging]
const publishList: readonly string[] = ["gh", "run", "list", "--workflow", "update.yml", "--event", "workflow_run", "--json", "databaseId,url,displayTitle", "--limit", "20"]
const publishRun: Step = [publishList, ok(JSON.stringify([{ databaseId: 999, url: "https://github.com/owner/tend/actions/runs/999", displayTitle: "v0.0.11" }, { databaseId: 222, url: TRUSTED_URL, displayTitle: "v0.0.12" }]))]
const releaseUrl: Step = [["gh", "release", "view", "v0.0.12", "--repo", DIST, "--json", "url", "--jq", ".url"], ok(`${RELEASE_URL}\n`)]
const looks = (minutes: number, step: Step): Step[] => Array.from({ length: minutes + 1 }, () => step)

test("a main with no commits since the published release stops green before touching any branch", async () => {
  const held = fake([...decide(TAGS).slice(0, 3), [["git", "rev-list", "--count", `refs/tags/v0.0.11..${MAIN}`], ok("0\n")]], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: "nothing new since v0.0.11" })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "stopped" })
})

test("a release whose trusted run has not ended stops the cut green", async () => {
  const held = fake([...decide(TAGS).slice(0, 4), releases("in_progress")], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: `a release is still running at ${TRUSTED_URL}; the next run cuts once it ends` })
  expect(held.calls).toEqual(held.expected)
})

test("a tag above the published release fails the run, naming the spent tag, so a trusted-only fault never spends a tag a day", async () => {
  const held = fake(decide(`${TAGS}v0.0.12\n`), "0.0.12")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "failed" })
  for (const part of ["v0.0.12 is above the latest published release v0.0.11", "spent", "A person must look", "retry"]) expect(held.summary()).toContain(part)
})

test("a retry past a spent tag cuts the patch after it", async () => {
  const held = fake([...decide(`${TAGS}v0.0.12\n`), noBranch("0.0.13"), ...commit("0.0.13")], "0.0.12")
  expect(await bump(held.io, setup, "retry")).toEqual({ kind: "gating", overrode: ["the spent tag v0.0.12, above the latest published release v0.0.11"], ...cut, version: "0.0.13", branch: branchOf("0.0.13") })
  expect(held.calls).toEqual(held.expected)
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.13"))
  expect(held.summary()).toContain("This retry overrode:\n\n- the spent tag v0.0.12, above the latest published release v0.0.11")
})

test("main pinned past every tag fails the run and asks for a re-cut with retry, not a hand tag", async () => {
  const held = fake(decide(TAGS), "0.0.12")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("main pins 0.0.12 with no v0.0.12 tag")
  expect(held.summary()).toContain("retry to re-cut on top of main as 0.0.13")
})

test("a retry over main's untagged pin re-pins on top of main, never pinning backwards", async () => {
  const held = fake([...decide(TAGS), noBranch("0.0.13"), ...commit("0.0.13")], "0.0.12")
  expect((await bump(held.io, setup, "retry")).kind).toBe("gating")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("This retry overrode:\n\n- main's untagged pin 0.0.12")
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.13"))
})

test("a scheduled run finds this main's release branch already tried and fails without deleting it", async () => {
  const held = fake([...decide(TAGS), ...triedBranch(MAIN)], "0.0.11")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain(`${BRANCH} was already tried on main ${MAIN}`)
  expect(held.files.get("packages/world/src/install.ts")).toBe(PIN_FILES["packages/world/src/install.ts"]("0.0.11"))
})

test("a retry deletes the tried branch, pins the next patch, records what its Tendies read and opens its pull request", async () => {
  const held = fake([...decide(TAGS), ...triedBranch(MAIN), deleted("0.0.12"), ...commit("0.0.12")], "0.0.11")
  expect(await bump(held.io, setup, "retry")).toEqual({ kind: "gating", overrode: [`the release branch ${BRANCH} already tried on main ${MAIN}, now deleted`], ...cut })
  expect(held.calls).toEqual(held.expected)
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.12"))
  expect(held.files.get(RELEASED)).toBe(`{ "release": "0.0.12" }\n`)
  expect(held.outputs).toEqual({ state: "gating", version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, pr: PR_URL })
})

test("a release branch left from an older main is replaced even by a scheduled run", async () => {
  const held = fake([...decide(TAGS), ...triedBranch(MOVED), deleted("0.0.12"), ...commit("0.0.12")], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "gating", overrode: [], ...cut })
  expect(held.summary()).not.toContain("overrode")
  expect(held.calls).toEqual(held.expected)
})

test("the merge waits for CI's pull request run to exist and pass", async () => {
  const held = fake([[ciList, ok("[]")], [ciList, ok("[]")], ciFound, view(CI, CI_URL, 1, "queued", "", []), passed(CI, CI_URL, 1), ...merged, ...rehearsing, passed(RUN, RUN_URL, 1), ...tagging], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("tagged")
  expect(held.calls).toEqual(held.expected)
})

test("a failing CI run on the PR stops before the merge and names its jobs", async () => {
  const held = fake([ciFound, view(CI, CI_URL, 1, "completed", "failure", [{ name: "Suite", conclusion: "failure" }, { name: "Types and boundaries", conclusion: "success" }])], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Suite", CI_URL, PR_URL, "Nothing was merged"]) expect(held.summary()).toContain(part)
})

test("CI that outlasts the land job's budget fails before the merge and says what was pending", async () => {
  const held = fake([ciFound, ...looks(BUDGET_MINUTES.land, view(CI, CI_URL, 1, "in_progress", "", []))], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.elapsed()).toBe(BUDGET_MINUTES.land * MINUTE)
  expect(held.summary()).toContain(`Out of time: the land job's ${BUDGET_MINUTES.land}-minute budget ran out while CI was still running on ${PR_URL}`)
})

test("a refused merge leaves the pull request open and nothing merged", async () => {
  const held = fake([...ciPassed, [mergeArgs, refused("GraphQL: not mergeable")]], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["not mergeable", "Nothing was merged", PR_URL]) expect(held.summary()).toContain(part)
})

test("the rehearsal runs on the commit the pin landed as, wherever main has moved since, and that commit is the one tagged", async () => {
  const held = fake([...ciPassed, ...merged, ...rehearsing, passed(RUN, RUN_URL, 1), ...tagging], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls.flat().some((one) => one.includes("rulesets") || one.includes("ls-remote"))).toBe(false)
})

test("a rehearsal failure outside the flaky phone jobs tags nothing, names the jobs and says main pins the version untagged", async () => {
  const held = fake([...ciPassed, ...merged, ...rehearsing, view(RUN, RUN_URL, 1, "in_progress", "", []), view(RUN, RUN_URL, 1, "completed", "failure", [{ name: "Desktop · fedora-43 · linux-x64", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "failure" }, { name: "Upgrade gate", conclusion: "failure" }])], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Desktop · fedora-43 · linux-x64", "iPad · in-place upgrade", RUN_URL, `${REHEARSAL} stays for inspection`, "main pins 0.0.12 untagged", "retry"]) expect(held.summary()).toContain(part)
  expect(held.outputs).toEqual({ state: "failed" })
})

test("flaky phone upgrades are rerun until they pass, then the landed commit is tagged", async () => {
  const held = fake([...ciPassed, ...merged, ...rehearsing, flaked(RUN, RUN_URL, 1), rerun(RUN), view(RUN, RUN_URL, 1, "completed", "failure", []), view(RUN, RUN_URL, 2, "in_progress", "", []), flaked(RUN, RUN_URL, 2), rerun(RUN), passed(RUN, RUN_URL, 3), ...tagging], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls).toEqual(held.expected)
})

test("flaky phone upgrades that still fail after two reruns fail the cut", async () => {
  const held = fake([...ciPassed, ...merged, ...rehearsing, flaked(RUN, RUN_URL, 1), rerun(RUN), flaked(RUN, RUN_URL, 2), rerun(RUN), flaked(RUN, RUN_URL, 3)], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("iPhone · in-place upgrade")
})

test("a tag push refused after the rehearsal fails the run, saying main pins the version untagged", async () => {
  const held = fake([...landing.slice(0, -1), [tagPush, refused("remote rejected")]], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Pushing v0.0.12 failed: remote rejected", "main pins 0.0.12 untagged", "retry"]) expect(held.summary()).toContain(part)
})

test("release tooling that changed on main since the landed commit stops before the tag, so no tag is spent on a run main's workflow would refuse", async () => {
  const held = fake([...ciPassed, ...merged, ...rehearsing, passed(RUN, RUN_URL, 1), [["git", "fetch", "origin", "main"], ok("")], [toolingDiff, { code: 1, stdout: "", stderr: "" }]], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of [`changed on main after ${LANDED} landed`, "main pins 0.0.12 untagged", "retry"]) expect(held.summary()).toContain(part)
  expect(held.calls.some((one) => one.includes("tag"))).toBe(false)
})

test("any error after the merge still says main pins the version untagged", async () => {
  const held = fake([...ciPassed, [mergeArgs, ok("")], [["gh", "pr", "view", PR_URL, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"], refused("HTTP 502")]], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["HTTP 502", "main pins 0.0.12 untagged", "retry"]) expect(held.summary()).toContain(part)
})

test("the happy path pins, lands, rehearses, tags and watches the publish run in the order of calls, never holding main", async () => {
  const held = fake([...decide(TAGS), noBranch("0.0.12"), ...commit("0.0.12"), ...landing, [publishList, ok("[]")], publishRun, view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", []), passed(TRUSTED, TRUSTED_URL, 1), releaseUrl], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "gating", overrode: [], ...cut })
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).toEqual({ kind: "released", url: RELEASE_URL })
  expect(held.calls).toEqual(held.expected)
  expect(held.summaries.at(-1)).toContain(RELEASE_URL)
  expect(held.calls.flat().some((one) => one.includes("rulesets"))).toBe(false)
})

test("the publish run reruns flaky phone jobs, and a failure that remains names the spent tag and the person who must look", async () => {
  const held = fake([publishRun, flaked(TRUSTED, TRUSTED_URL, 1), rerun(TRUSTED), view(TRUSTED, TRUSTED_URL, 2, "completed", "failure", [{ name: "Sign desktop", conclusion: "failure" }])], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Sign desktop", TRUSTED_URL, "v0.0.12 is spent", "stops until a person looks"]) expect(held.summary()).toContain(part)
})

test("a tag whose publish run never starts fails after waiting half an hour, ignoring runs for other tags", async () => {
  const other: Step = [publishList, ok(JSON.stringify([{ databaseId: 999, url: "https://github.com/owner/tend/actions/runs/999", displayTitle: "v0.0.11" }]))]
  const held = fake(looks(30, other), "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.elapsed()).toBe(30 * MINUTE)
})

test("a publish run that outlasts the watch job's budget fails with a summary saying it may still publish", async () => {
  const held = fake([publishRun, ...looks(BUDGET_MINUTES.watch, view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", []))], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain(`while the trusted release run ${TRUSTED_URL} was still running`)
  expect(held.summary()).toContain("may still publish")
})

type Workflow = { "run-name"?: string; jobs: Record<string, { name?: string; if: string; needs?: string[]; outputs?: Record<string, string>; "timeout-minutes": number; steps: { run?: string; env?: Record<string, string> }[] }> }
const workflow = async (file: string): Promise<Workflow> => Bun.YAML.parse(await Bun.file(resolve(import.meta.dir, "../../.github/workflows", file)).text()) as Workflow
const flow = (await workflow("cut-release.yml")) as Workflow & { on: { workflow_dispatch: { inputs: { retry: Record<string, unknown> } } } & Record<string, unknown>; permissions: unknown; concurrency: { "cancel-in-progress": boolean } }

test("each job's budget, shared by all its waits, ends well inside its timeout", () => {
  for (const phase of ["land", "watch"] as const) expect(BUDGET_MINUTES[phase] + 15).toBeLessThanOrEqual(flow.jobs[phase]!["timeout-minutes"])
})

test("the cut workflow runs daily or by hand on main, one at a time, with the release token only where it acts", async () => {
  const text = await Bun.file(resolve(import.meta.dir, "../../.github/workflows/cut-release.yml")).text()
  expect(Object.keys(flow.on).sort()).toEqual(["schedule", "workflow_dispatch"])
  expect(flow.on.workflow_dispatch.inputs.retry).toEqual({ description: expect.any(String), type: "boolean", required: true })
  expect(flow.permissions).toEqual({})
  expect(flow.concurrency["cancel-in-progress"]).toBe(false)
  expect(flow.jobs.bump!.if).toBe("github.ref == 'refs/heads/main'")
  expect(flow.jobs.bump!.steps[0]!.run).toContain("RELEASE_TOKEN")
  expect(Object.entries(flow.jobs).map(([name, job]) => [name, job.needs ?? [], job.steps.at(-1)!.run])).toEqual([
    ["bump", [], "bun tooling/release/cut.ts bump"],
    ["land", ["bump"], "bun tooling/release/cut.ts land"],
    ["watch", ["land"], "bun tooling/release/cut.ts watch"],
  ])
  expect(flow.jobs.land!.steps.at(-1)!.env!.PR).toBe("${{ needs.bump.outputs.pr }}")
  for (const [, uses] of text.matchAll(/uses: (\S+)/g)) expect(uses).toMatch(/@[a-f0-9]{40}$/)
  expect(text).not.toMatch(/github\.token|GITHUB_TOKEN|pull_request_target|default:|Administration|ruleset/)
})

test("the publish run carries its tag as its name, since it runs on main's tip and only the tag says which release it is", async () => {
  expect((await workflow("update.yml"))["run-name"]).toBe("${{ github.event_name == 'workflow_run' && github.event.workflow_run.display_title || github.ref_name }}")
})
