import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { BUDGET_MINUTES, HOLD, TIP_CHECKED, bump, land, unlock, watch, type Cut, type Io, type Ran, type Setup } from "./cut"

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
const RUN = "111"
const RUN_URL = "https://github.com/owner/tend/actions/runs/111"
const CI = "333"
const CI_URL = "https://github.com/owner/tend/actions/runs/333"
const TRUSTED = "222"
const TRUSTED_URL = "https://github.com/owner/tend/actions/runs/222"
const PR_URL = "https://github.com/owner/tend/pull/42"
const setup: Setup = { distribution: DIST, author: { name: "Release Author", email: "author@example.com" } }
const cut: Cut = { version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, run: RUN }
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

const HOLD_ID = 77
const holds = (enforcement: string): Step => [["gh", "api", "repos/{owner}/{repo}/rulesets?per_page=100"], ok(JSON.stringify([{ id: 5, name: "Keep main on reviewed history", enforcement: "active" }, { id: HOLD_ID, name: HOLD, enforcement }]))]
const enforced = (enforcement: string): Step => [["gh", "api", "-X", "PUT", `repos/{owner}/{repo}/rulesets/${HOLD_ID}`, "-f", `enforcement=${enforcement}`], ok("{}")]
const locks: Step[] = [holds("disabled"), enforced("active")]
const unlocks: Step[] = [holds("active"), enforced("disabled")]
const isUnlock = (argv: readonly string[]): boolean => argv.join(" ") === enforced("disabled")[0].join(" ")
const isLock = (argv: readonly string[]): boolean => argv.join(" ") === enforced("active")[0].join(" ")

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
const dispatchList = (branch: string): readonly string[] => ["gh", "run", "list", "--workflow", "update.yml", "--branch", branch, "--commit", HEAD, "--event", "workflow_dispatch", "--json", "databaseId,url", "--limit", "1"]
const commit = (version: string): Step[] => [
  [["git", "checkout", "-B", branchOf(version), MAIN], ok("")],
  [["bun", "tooling/guidance.ts", "released", version], ok(`{ "release": "${version}" }\n`)],
  [["git", "add", "--", "packages/world/src/install.ts", "native/shell/Cargo.toml", "native/shell/Cargo.lock", RELEASED], ok("")],
  [["git", ...AUTHOR, "commit", "--quiet", "-m", subjectOf(version)], ok("")],
  [["git", "rev-parse", "HEAD"], ok(`${HEAD}\n`)],
  [["git", "push", "origin", `HEAD:refs/heads/${branchOf(version)}`], ok("")],
  [["gh", "workflow", "run", "update.yml", "--ref", branchOf(version)], ok("")],
  [dispatchList(branchOf(version)), ok("[]")],
  [dispatchList(branchOf(version)), ok(JSON.stringify([{ databaseId: 111, url: RUN_URL }]))],
]

type Job = { readonly name: string; readonly conclusion: string }
const view = (id: string, url: string, attempt: number, status: string, conclusion: string, jobs: readonly Job[]): Step =>
  [["gh", "run", "view", id, "--json", "attempt,status,conclusion,url,jobs"], ok(JSON.stringify({ attempt, status, conclusion, url, jobs: jobs.map((one) => ({ ...one, url: `${url}/job/${one.name.length}` })) }))]
const passed = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "success", [{ name: "iPhone · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "success" }])
const flaked = (id: string, url: string, attempt: number): Step => view(id, url, attempt, "completed", "failure", [{ name: "iPhone · in-place upgrade", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "success" }, { name: "Upgrade gate", conclusion: "failure" }, { name: "Verify source and sign eligible phones", conclusion: "skipped" }])
const rerun = (id: string): Step => [["gh", "run", "rerun", id, "--failed"], ok("")]
const mainAt = (sha: string): Step => [["git", "ls-remote", "origin", "refs/heads/main"], ok(`${sha}\trefs/heads/main\n`)]
const opened: Step = [["gh", "pr", "create", "--base", "main", "--head", BRANCH, "--title", subjectOf("0.0.12"), "--body", `The cut release workflow pinned Tend 0.0.12 on main ${MAIN}, and its rehearsal passed: ${RUN_URL}`], ok(`${PR_URL}\n`)]
const ciList: readonly string[] = ["gh", "run", "list", "--workflow", "ci.yml", "--commit", HEAD, "--event", "pull_request", "--json", "databaseId,url", "--limit", "1"]
const ciFound: Step = [ciList, ok(JSON.stringify([{ databaseId: 333, url: CI_URL }]))]
const ciPassed: Step[] = [ciFound, passed(CI, CI_URL, 1)]
const mergeArgs = ["gh", "pr", "merge", "42", "--rebase", "--match-head-commit", HEAD]
const merging = (merge: Ran): Step[] => [holds("active"), enforced("disabled"), [mergeArgs, merge], enforced("active")]
const merged = (as: string): Step[] => [
  ...merging(ok("")),
  [["git", "fetch", "origin", "main"], ok("")],
  [["gh", "pr", "view", "42", "--json", "mergeCommit", "--jq", ".mergeCommit.oid"], ok(`${as}\n`)],
]
const trees = (left: string, right: string): Step => [["git", "rev-parse", `${LANDED}^{tree}`, `${HEAD}^{tree}`], ok(`${left}\n${right}\n`)]
const tagCreated: Step = [["git", ...AUTHOR, "tag", "-a", "v0.0.12", LANDED, "-m", "Tend 0.0.12"], ok("")]
const tagPush: readonly string[] = ["git", "push", "origin", "refs/tags/v0.0.12"]
const throughMerge: Step[] = [mainAt(MAIN), opened, [ciList, ok("[]")], ciFound, view(CI, CI_URL, 1, "in_progress", "", []), passed(CI, CI_URL, 1), mainAt(MAIN), ...merged(LANDED)]
const landing: Step[] = [...throughMerge, trees("aaaa", "aaaa"), mainAt(LANDED), tagCreated, [tagPush, ok("")]]
const trustedList: readonly string[] = ["gh", "run", "list", "--workflow", "update.yml", "--event", "workflow_run", "--commit", LANDED, "--json", "databaseId,url", "--limit", "1"]
const trustedRun: Step = [trustedList, ok(JSON.stringify([{ databaseId: 222, url: TRUSTED_URL }]))]
const looks = (minutes: number, step: Step): Step[] => Array.from({ length: minutes + 1 }, () => step)

test("a main with no commits since the published release stops green before touching any branch", async () => {
  const held = fake([...locks, ...decide(TAGS).slice(0, 3), [["git", "rev-list", "--count", `refs/tags/v0.0.11..${MAIN}`], ok("0\n")], ...unlocks], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: "nothing new since v0.0.11" })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ lock: "taken", state: "stopped" })
})

test("a release whose trusted run has not ended stops the cut green", async () => {
  const held = fake([...locks, ...decide(TAGS).slice(0, 4), releases("in_progress"), ...unlocks], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "stopped", why: `a release is still running at ${TRUSTED_URL}; the next run cuts once it ends` })
  expect(held.calls).toEqual(held.expected)
})

test("a tag above the published release fails the run, naming the spent tag, so a trusted-only fault never spends a tag a day", async () => {
  const held = fake([...locks, ...decide(`${TAGS}v0.0.12\n`), ...unlocks], "0.0.12")
  const result = await bump(held.io, setup, "first")
  expect(result.kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ lock: "taken", state: "failed" })
  for (const part of ["v0.0.12 is above the latest published release v0.0.11", "spent", "A person must look", "retry"]) expect(held.summary()).toContain(part)
})

test("a retry past a spent tag cuts the patch after it", async () => {
  const held = fake([...locks, ...decide(`${TAGS}v0.0.12\n`), noBranch("0.0.13"), ...commit("0.0.13")], "0.0.12")
  expect(await bump(held.io, setup, "retry")).toEqual({ kind: "gating", overrode: ["the spent tag v0.0.12, above the latest published release v0.0.11"], ...cut, version: "0.0.13", branch: branchOf("0.0.13") })
  expect(held.calls).toEqual(held.expected)
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.13"))
  expect(held.summary()).toContain("This retry overrode:\n\n- the spent tag v0.0.12, above the latest published release v0.0.11")
})

test("main pinned past every tag fails the run and asks for a re-cut with retry, not a hand tag", async () => {
  const held = fake([...locks, ...decide(TAGS), ...unlocks], "0.0.12")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("main pins 0.0.12 with no v0.0.12 tag")
  expect(held.summary()).toContain("retry to re-cut on top of main as 0.0.13")
  expect(held.summary()).not.toContain("by hand as docs")
})

test("a retry over main's untagged pin re-pins on top of main and rehearses, never pinning backwards", async () => {
  const held = fake([...locks, ...decide(TAGS), noBranch("0.0.13"), ...commit("0.0.13")], "0.0.12")
  expect((await bump(held.io, setup, "retry")).kind).toBe("gating")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("This retry overrode:\n\n- main's untagged pin 0.0.12")
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.13"))
})

test("a scheduled run finds this main's release branch already tried and fails without deleting it", async () => {
  const held = fake([...locks, ...decide(TAGS), ...triedBranch(MAIN), ...unlocks], "0.0.11")
  const result = await bump(held.io, setup, "first")
  expect(result.kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ lock: "taken", state: "failed" })
  expect(held.summary()).toContain(`${BRANCH} was already tried on main ${MAIN}`)
  expect(held.files.get("packages/world/src/install.ts")).toBe(PIN_FILES["packages/world/src/install.ts"]("0.0.11"))
})

test("a retry deletes the tried branch, pins the next patch, records what its Tendies read and starts the rehearsal", async () => {
  const held = fake([...locks, ...decide(TAGS), ...triedBranch(MAIN), deleted("0.0.12"), ...commit("0.0.12")], "0.0.11")
  expect(await bump(held.io, setup, "retry")).toEqual({ kind: "gating", overrode: [`the release branch ${BRANCH} already tried on main ${MAIN}, now deleted`], ...cut })
  expect(held.calls).toEqual(held.expected)
  for (const [path, text] of Object.entries(PIN_FILES)) expect(held.files.get(path)).toBe(text("0.0.12"))
  expect(held.summary()).toContain(`This retry overrode:\n\n- the release branch ${BRANCH} already tried on main ${MAIN}, now deleted`)
  expect(held.files.get(RELEASED)).toBe(`{ "release": "0.0.12" }\n`)
  expect(held.outputs).toEqual({ lock: "taken", state: "gating", version: "0.0.12", branch: BRANCH, main: MAIN, head: HEAD, run: RUN })
  expect(held.calls.filter(isUnlock)).toEqual([])
})

test("a release branch left from an older main is replaced even by a scheduled run", async () => {
  const held = fake([...locks, ...decide(TAGS), ...triedBranch(MOVED), deleted("0.0.12"), ...commit("0.0.12")], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "gating", overrode: [], ...cut })
  expect(held.summary()).not.toContain("overrode")
  expect(held.calls).toEqual(held.expected)
})

test("a rehearsal failure outside the flaky phone jobs stops with no PR and no tag, naming the jobs and the run", async () => {
  const held = fake([view(RUN, RUN_URL, 1, "in_progress", "", []), view(RUN, RUN_URL, 1, "completed", "failure", [{ name: "Desktop · fedora-43 · linux-x64", conclusion: "failure" }, { name: "iPad · in-place upgrade", conclusion: "failure" }, { name: "Upgrade gate", conclusion: "failure" }]), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Desktop · fedora-43 · linux-x64", "iPad · in-place upgrade", RUN_URL, BRANCH, "Nothing was released"]) expect(held.summary()).toContain(part)
  expect(held.outputs).toEqual({ state: "failed" })
})

test("flaky phone upgrades are rerun until they pass, then the cut waits for CI on the PR, lands and tags", async () => {
  const held = fake([flaked(RUN, RUN_URL, 1), rerun(RUN), view(RUN, RUN_URL, 1, "completed", "failure", []), view(RUN, RUN_URL, 2, "in_progress", "", []), flaked(RUN, RUN_URL, 2), rerun(RUN), passed(RUN, RUN_URL, 3), ...landing], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "tagged", version: "0.0.12", sha: LANDED })
})

test("flaky phone upgrades that still fail after two reruns fail the cut", async () => {
  const held = fake([flaked(RUN, RUN_URL, 1), rerun(RUN), flaked(RUN, RUN_URL, 2), rerun(RUN), flaked(RUN, RUN_URL, 3), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("iPhone · in-place upgrade")
})

test("the rehearsal's own checks on the PR head never stand in for CI: the merge waits for CI's pull request run to exist and pass", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, [ciList, ok("[]")], [ciList, ok("[]")], ciFound, view(CI, CI_URL, 1, "queued", "", []), passed(CI, CI_URL, 1), mainAt(MAIN), ...merged(LANDED), trees("aaaa", "aaaa"), mainAt(LANDED), tagCreated, [tagPush, ok("")]], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("tagged")
  expect(held.calls).toEqual(held.expected)
  expect(held.calls.findIndex((one) => one[0] === "gh" && one[2] === "merge")).toBeGreaterThan(held.calls.findIndex((one) => one.join(" ") === passed(CI, CI_URL, 1)[0].join(" ")))
})

test("a failing CI run on the PR stops before the merge and names its jobs", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ciFound, view(CI, CI_URL, 1, "completed", "failure", [{ name: "Suite", conclusion: "failure" }, { name: "Types and boundaries", conclusion: "success" }]), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Suite", CI_URL, PR_URL, "Nothing was merged"]) expect(held.summary()).toContain(part)
})

test("CI that outlasts the land job's budget fails before the merge and says what was pending", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ciFound, ...looks(BUDGET_MINUTES.land, view(CI, CI_URL, 1, "in_progress", "", [])), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.elapsed()).toBe(BUDGET_MINUTES.land * MINUTE)
  expect(held.summary()).toContain(`Out of time: the land job's ${BUDGET_MINUTES.land}-minute budget ran out while CI was still running on ${PR_URL}`)
})

test("main moving during the rehearsal stops before a PR, since the gate tested this exact tree", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MOVED), ...unlocks], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "stopped", why: "main moved during the cut; the next run cuts again" })
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ state: "stopped" })
})

test("main moving while CI ran stops before the merge", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ...ciPassed, mainAt(MOVED), ...unlocks], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "stopped", why: "main moved during the cut; the next run cuts again" })
  expect(held.calls).toEqual(held.expected)
})

test("a merge refused because main moved says the next run re-cuts", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ...ciPassed, mainAt(MAIN), ...merging(refused("Base branch was modified")), mainAt(MOVED), ...unlocks], "0.0.11")
  const result = await land(held.io, setup, cut)
  expect(result.kind).toBe("stopped")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain("the next run re-cuts")
})

test("main moving past the merge commit before the tag pushes no tag, since the trusted release needs its tag on main's tip", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), ...throughMerge, trees("aaaa", "aaaa"), mainAt(MOVED), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of [`main moved on to ${MOVED} before the tag`, "No tag was pushed", "main now pins 0.0.12 untagged", "retry to re-cut on top of main"]) expect(held.summary()).toContain(part)
  expect(held.outputs).toEqual({ state: "failed" })
})

test("an unmoved main tags the pull request's own merge commit at its tip", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), ...landing], "0.0.11")
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(held.calls).toEqual(held.expected)
})

test("a merge commit whose tree differs from the tested head fails before the tag and asks for a re-cut", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), ...throughMerge, trees("aaaa", "bbbb"), ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of [`does not hold the tree tested at ${HEAD}`, "main now pins 0.0.12 untagged", "retry to re-cut on top of main"]) expect(held.summary()).toContain(part)
})

test("a tag push refused after the merge fails the run, saying main is pinned untagged and needs a re-cut", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), ...throughMerge, trees("aaaa", "aaaa"), mainAt(LANDED), tagCreated, [tagPush, refused("remote rejected")], ...unlocks], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["pushing v0.0.12 failed: remote rejected", "main now pins 0.0.12 untagged", "retry"]) expect(held.summary()).toContain(part)
  expect(held.outputs).toEqual({ state: "failed" })
})

test("the happy path bumps, gates, lands, tags and watches the trusted release in the order of calls", async () => {
  const held = fake([...locks, ...decide(TAGS), noBranch("0.0.12"), ...commit("0.0.12"), passed(RUN, RUN_URL, 1), ...landing, trustedRun, view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", []), view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", [{ name: TIP_CHECKED, conclusion: "success" }]), ...unlocks, passed(TRUSTED, TRUSTED_URL, 1), [["gh", "release", "view", "v0.0.12", "--repo", DIST, "--json", "url", "--jq", ".url"], ok("https://github.com/owner/tend/releases/tag/v0.0.12\n")]], "0.0.11")
  expect(await bump(held.io, setup, "first")).toEqual({ kind: "gating", overrode: [], ...cut })
  expect(await land(held.io, setup, cut)).toEqual({ kind: "tagged", version: "0.0.12", sha: LANDED })
  expect(await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).toEqual({ kind: "released", url: "https://github.com/owner/tend/releases/tag/v0.0.12" })
  expect(held.calls).toEqual(held.expected)
  expect(held.summaries.at(-1)).toContain("https://github.com/owner/tend/releases/tag/v0.0.12")
  expect(held.calls.map((argv) => (isLock(argv) ? "lock" : isUnlock(argv) ? "unlock" : null)).filter((one) => one !== null)).toEqual(["lock", "unlock", "lock", "unlock"])
})

test("the trusted run reruns flaky phone jobs, and a failure that remains names the spent tag and the person who must look", async () => {
  const held = fake([trustedRun, flaked(TRUSTED, TRUSTED_URL, 1), rerun(TRUSTED), view(TRUSTED, TRUSTED_URL, 2, "completed", "failure", [{ name: "Sign desktop", conclusion: "failure" }]), ...unlocks], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  for (const part of ["Sign desktop", TRUSTED_URL, "v0.0.12 is spent", "stops until a person looks"]) expect(held.summary()).toContain(part)
})

test("a tag whose trusted run never starts fails after waiting half an hour", async () => {
  const held = fake([...looks(30, [trustedList, ok("[]")]), ...unlocks], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.elapsed()).toBe(30 * MINUTE)
})

test("a trusted run that outlasts the watch job's budget fails with a summary saying it may still publish", async () => {
  const held = fake([trustedRun, ...looks(BUDGET_MINUTES.watch, view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", [])), ...unlocks], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.summary()).toContain(`while the trusted release run ${TRUSTED_URL} was still running`)
  expect(held.summary()).toContain("may still publish")
})

type Workflow = { jobs: Record<string, { name?: string; uses?: string; if: string; needs?: string[]; outputs?: Record<string, string>; "timeout-minutes": number; steps: { run?: string; env?: Record<string, string> }[] }> }
const workflow = async (file: string): Promise<Workflow> => Bun.YAML.parse(await Bun.file(resolve(import.meta.dir, "../../.github/workflows", file)).text()) as Workflow
const flow = (await workflow("cut-release.yml")) as Workflow & { on: { workflow_dispatch: { inputs: { retry: Record<string, unknown> } } } & Record<string, unknown>; permissions: unknown; concurrency: { "cancel-in-progress": boolean } }

test("each job's budget, shared by all its waits, ends well inside its timeout", () => {
  for (const phase of ["bump", "land", "watch"] as const) expect(BUDGET_MINUTES[phase] + 15).toBeLessThanOrEqual(flow.jobs[phase]!["timeout-minutes"])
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
    ["unlock", ["bump", "land", "watch"], "bun tooling/release/cut.ts unlock"],
  ])
  for (const [, uses] of text.matchAll(/uses: (\S+)/g)) expect(uses).toMatch(/@[a-f0-9]{40}$/)
  expect(text).not.toMatch(/github\.token|GITHUB_TOKEN|pull_request_target|default:/)
})

test("a last job lets main move again however the cut ended, unless the cut found main already held", () => {
  const job = flow.jobs.unlock!
  expect(job.if).toBe("always() && github.ref == 'refs/heads/main' && needs.bump.outputs.lock == 'taken'")
  expect(job.steps.at(-1)).toEqual({ env: { GH_TOKEN: "${{ secrets.RELEASE_TOKEN }}" }, run: "bun tooling/release/cut.ts unlock" })
  expect(flow.jobs.bump!.outputs!.lock).toBe("${{ steps.bump.outputs.lock }}")
  expect(flow.jobs.bump!.steps[0]!.run).toContain("Administration")
  expect(flow.jobs.bump!.steps[0]!.run).toContain("403")
})

test("the job the watch waits for is the trusted run's last check that main's tip is the tag", async () => {
  const [caller, callee] = TIP_CHECKED.split(" / ")
  const mobile = Object.values((await workflow("update.yml")).jobs).find((one) => one.name === caller)!
  expect(mobile.uses).toBe("./.github/workflows/phone-beta.yml")
  expect((await workflow("phone-beta.yml")).jobs[callee!]!.steps.at(-1)!.run).toContain("tooling/release/protection.ts phones")
})

test("a lock already on at the start fails the cut, leaves the lock alone and says how to clear it", async () => {
  const held = fake([holds("active")], "0.0.11")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
  expect(held.outputs).toEqual({ lock: "held", state: "failed" })
  for (const part of [`"${HOLD}" already holds main`, `gh api -X PUT repos/{owner}/{repo}/rulesets/${HOLD_ID} -f enforcement=disabled`]) expect(held.summary()).toContain(part)
})

test("the cut takes the lock before it reads main", async () => {
  const held = fake([...locks, [["git", "fetch", "--tags", "origin", "main"], refused("offline")], ...unlocks], "0.0.11")
  await expect(bump(held.io, setup, "first")).rejects.toThrow("offline")
  expect(held.calls).toEqual(held.expected)
})

test("a missing lock ruleset fails before anything else and points at the one-time setup", async () => {
  const held = fake([[["gh", "api", "repos/{owner}/{repo}/rulesets?per_page=100"], ok("[]")]], "0.0.11")
  await expect(bump(held.io, setup, "first")).rejects.toThrow(new RegExp(`No ruleset named "${HOLD}".*docs/releasing\\.md`))
  expect(held.calls).toEqual(held.expected)
})

test("a token without Administration read and write is named when the ruleset call returns 403", async () => {
  const held = fake([[["gh", "api", "repos/{owner}/{repo}/rulesets?per_page=100"], refused("gh: Resource not accessible by personal access token (HTTP 403)")]], "0.0.11")
  await expect(bump(held.io, setup, "first")).rejects.toThrow("Administration: Read and write")
})

test("main is unlocked only for the merge call and locked again before the tree and tip checks", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), ...landing], "0.0.11")
  expect((await land(held.io, setup, cut)).kind).toBe("tagged")
  expect(held.calls).toEqual(held.expected)
  const at = (argv: readonly string[]): number => held.calls.findIndex((one) => one.join(" ") === argv.join(" "))
  const opened = held.calls.findIndex(isUnlock)
  expect(held.calls.filter(isUnlock)).toHaveLength(1)
  expect([opened + 1, opened + 2]).toEqual([at(mergeArgs), held.calls.findIndex(isLock)])
  expect(held.calls.findIndex(isLock)).toBeLessThan(at(trees("aaaa", "aaaa")[0]))
})

test("a merge that fails for any reason but a moved main locks again, then unlocks as the cut errors", async () => {
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ...ciPassed, mainAt(MAIN), ...merging(refused("GraphQL: not mergeable")), mainAt(MAIN), ...unlocks], "0.0.11")
  await expect(land(held.io, setup, cut)).rejects.toThrow("not mergeable")
  expect(held.calls).toEqual(held.expected)
})

test("the watch keeps main locked until the trusted run's tip check passes, then unlocks once and keeps watching", async () => {
  const checking = view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", [{ name: TIP_CHECKED, conclusion: "" }])
  const checked = view(TRUSTED, TRUSTED_URL, 1, "in_progress", "", [{ name: TIP_CHECKED, conclusion: "success" }])
  const done = view(TRUSTED, TRUSTED_URL, 1, "completed", "success", [{ name: TIP_CHECKED, conclusion: "success" }])
  const held = fake([trustedRun, checking, checked, ...unlocks, checked, done, [["gh", "release", "view", "v0.0.12", "--repo", DIST, "--json", "url", "--jq", ".url"], ok("https://github.com/owner/tend/releases/tag/v0.0.12\n")]], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("released")
  expect(held.calls).toEqual(held.expected)
})

test("the trusted run's tip check passing before a failure still unlocks only once", async () => {
  const held = fake([trustedRun, view(TRUSTED, TRUSTED_URL, 1, "completed", "failure", [{ name: TIP_CHECKED, conclusion: "success" }, { name: "Sign desktop", conclusion: "failure" }]), ...unlocks], "0.0.11")
  expect((await watch(held.io, setup, { version: "0.0.12", sha: LANDED })).kind).toBe("failed")
  expect(held.calls).toEqual(held.expected)
})

test("unlocking a main that is already free sets the lock off again and nothing else", async () => {
  const held = fake([holds("disabled"), enforced("disabled")], "0.0.11")
  await unlock(held.io)
  expect(held.calls).toEqual(held.expected)
})

test("the cut marks the lock taken before turning it on, so a failed turn-on is still let go by the last job", async () => {
  const held = fake([holds("disabled"), [enforced("active")[0], refused("HTTP 502")]], "0.0.11")
  await expect(bump(held.io, setup, "first")).rejects.toThrow("HTTP 502")
  expect(held.outputs).toEqual({ lock: "taken" })
})

test("a hold already on is reported held, so the last job leaves it alone", async () => {
  const held = fake([holds("active")], "0.0.11")
  expect((await bump(held.io, setup, "first")).kind).toBe("failed")
  expect(held.outputs).toEqual({ lock: "held", state: "failed" })
})

test("letting main move again retries a failed call twice before giving up", async () => {
  const failing: Step = [enforced("disabled")[0], refused("HTTP 502")]
  const recovers = fake([holds("active"), failing, holds("active"), failing, ...unlocks], "0.0.11")
  await unlock(recovers.io)
  expect(recovers.calls).toEqual(recovers.expected)
  expect(recovers.elapsed()).toBe(40_000)
  const stuck = fake([holds("active"), failing, holds("active"), failing, holds("active"), failing], "0.0.11")
  await expect(unlock(stuck.io)).rejects.toThrow("HTTP 502")
  expect(stuck.calls).toEqual(stuck.expected)
})

test("when the cut errors and main cannot be let go, both reasons are reported", async () => {
  const failing: Step = [enforced("disabled")[0], refused("HTTP 502")]
  const held = fake([passed(RUN, RUN_URL, 1), mainAt(MAIN), opened, ...ciPassed, mainAt(MAIN), ...merging(refused("GraphQL: not mergeable")), mainAt(MAIN), holds("active"), failing, holds("active"), failing, holds("active"), failing], "0.0.11")
  const error = await land(held.io, setup, cut).then(() => null, (thrown: unknown) => thrown as Error)
  expect(error!.message).toContain("not mergeable")
  expect(error!.message).toContain("Main is still held")
  expect(error!.message).toContain("HTTP 502")
})
