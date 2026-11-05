import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"

import { placementsOf } from "../../examples/stations/brian/lib/pr-station/retiring"
import { FIXERS, REVIEWERS } from "../../examples/stations/brian/lib/pr-station/side"
import { splitFromPrs, type SplitSide } from "../../examples/stations/brian/lib/pr-station/split-migration"
import { PREPARED_HEAD, tendOf, type Tend } from "../../examples/stations/brian/lib/pr-station/testing/tend"
import { DEV, ME, type World } from "../../examples/stations/brian/lib/pr-station/testing/world"
import { COMMITS_ONLY_REF } from "../../examples/stations/brian/lib/commits-only"
import { repo } from "../../tooling/verification/rules-engine-lab/materialize"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"

const runtime = labBunRuntime()
const cache = join(repo, ".cache/fixers-reviewers")
const roots: string[] = []
const stands: Tend[] = []
afterEach(async () => {
  for (const tend of stands.splice(0)) tend.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const MINE = 1
const THEIRS = 7
const OLD_PRS: World["prs"] = [
  { number: MINE, author: ME, ci: "failing", failingChecks: ["unit"], remembered: { selfReviewedAtHead: true } },
  { number: THEIRS, ci: "green", requestedReviewers: [ME] },
]
const SWITCHED_ON = { fixing: "on", reviewing: "on" } as const

/** One state root as the installed daemon lays it out: the old station's files under `prs/`, with a fix and a review in flight. */
const oldStateRoot = async (): Promise<Map<string, string>> => {
  const written = new Map<string, string>()
  const old = await tendOf({ switches: SWITCHED_ON, prs: OLD_PRS }, { filesFrom: written })
  stands.push(old)
  await old.tick()
  const root = new Map<string, string>()
  for (const [path, text] of written) if (path.startsWith("/state/prs.json")) root.set(path.replace("/state/", "/state/prs/"), text)
  return root
}

const split = async (root: Map<string, string>, side: SplitSide) => await splitFromPrs(side, { read: async (path) => root.get(path) ?? null, write: async (path, text) => { root.set(path, text) } }, { from: "/state/prs/prs.json", to: `/state/${side}/prs.json`, leaseBook: "/state/leases/book.json", me: DEV })

const startsOf = (tend: Tend) => tend.happened.flatMap((event) => (event.kind === "started" ? [{ pr: event.pr, session: event.session, goal: event.goal.split(" (")[0] }] : []))

test("the three real station entries load side by side: Fixers and Reviewers each seat a lead, and the retiring prs station answers every old verb", async () => {
  await mkdir(cache, { recursive: true })
  const root = await mkdtemp(join(cache, "entries-"))
  roots.push(root)
  const program = `import { buildStationSourceInProcess, loadStationBundle } from ${JSON.stringify(join(repo, "apps/daemon/src/stations/station-build.ts"))};
import { realTimers } from ${JSON.stringify(join(repo, "packages/protocol/src/timers.ts"))};
import { writeFile } from "node:fs/promises";
for (const name of ["fixers", "reviewers", "prs"]) {
  const path = ${JSON.stringify(root)} + "/" + name + ".mjs";
  await writeFile(path, await buildStationSourceInProcess(${JSON.stringify(join(repo, "examples/stations/brian/stations"))} + "/" + name + "/tend.station.ts"));
  const config = await loadStationBundle({ bundlePath: path, timers: realTimers });
  console.log(JSON.stringify({ id: config.id, title: config.title, seats: Object.keys(config.agents?.seats ?? {}), actions: Object.keys(config.actions ?? {}) }));
}`
  const child = Bun.spawn([runtime.executable, "-e", program], { cwd: repo,
    env: { PATH: runtime.path, HOME: root, XDG_STATE_HOME: join(root, "state"), XDG_CONFIG_HOME: join(root, "config"), PRS_REPOSITORY: "fixture-org/fixture-repo", PRS_WORKSPACE_REPO: "tend", PRS_DEV_LOGIN: "fixture-dev" },
    stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (code !== 0) throw new Error(error)
  const loaded = output.trim().split("\n").map((line) => JSON.parse(line) as { id: string; title: string; seats: string[]; actions: string[] })
  expect(loaded.map(({ id, title, seats }) => ({ id, title, seats }))).toEqual([
    { id: "fixers", title: "Fixers", seats: ["lead"] },
    { id: "reviewers", title: "Reviewers", seats: ["lead"] },
    { id: "prs", title: "Pull Requests (retiring)", seats: [] },
  ])
  expect(loaded[0]!.actions).toContain("push")
  expect(loaded[1]!.actions).not.toContain("push")
  expect(loaded[2]!.actions).toEqual(expect.arrayContaining(["report", "progress", "push", "mergeRules", "post"]))
  expect(new Set(loaded[2]!.actions)).toEqual(new Set([...loaded[0]!.actions, ...loaded[1]!.actions]))
}, 120_000)

test("an old Pull Requests state dir splits on boot: each page lists its own PR, the moved sessions keep their lanes, and nothing starts twice", async () => {
  const root = await oldStateRoot()
  const oldState = root.get("/state/prs/prs.json")!
  expect([placementsOf(oldState)("sess-1"), placementsOf(oldState)("sess-2")]).toEqual([{ side: "fixers", pr: MINE, lane: "fix" }, { side: "reviewers", pr: THEIRS, lane: "review" }])
  await split(root, "fixers")
  await split(root, "reviewers")
  const fixers = await tendOf({ switches: SWITCHED_ON, prs: [{ ...OLD_PRS[0]!, remembered: { session: { id: "sess-1", state: "running", role: "fix" } } }, OLD_PRS[1]!] }, { side: FIXERS, filesFrom: root })
  stands.push(fixers)
  fixers.wear("sess-1", [{ kind: COMMITS_ONLY_REF, id: String(MINE) }])
  await fixers.tick()
  const reviewers = await tendOf({ switches: SWITCHED_ON, prs: [OLD_PRS[0]!, { ...OLD_PRS[1]!, remembered: { session: { id: "sess-2", state: "running", role: "review" } } }] }, { side: REVIEWERS, filesFrom: root })
  stands.push(reviewers)
  await reviewers.tick()
  expect(fixers.rows().map((row) => row.number)).toEqual([MINE])
  expect(reviewers.rows().map((row) => row.number)).toEqual([THEIRS])
  expect([...startsOf(fixers), ...startsOf(reviewers)]).toEqual([])
})

test("after the split one PR of each kind goes through its lane: the moved first-line fix is pushed by Fixers after a second pass, and the moved review is posted by Reviewers", async () => {
  const root = await oldStateRoot()
  await split(root, "fixers")
  await split(root, "reviewers")
  const fixers = await tendOf({ switches: SWITCHED_ON, prs: [{ ...OLD_PRS[0]!, remembered: { session: { id: "sess-1", state: "running", role: "fix" } } }, OLD_PRS[1]!] }, { side: FIXERS, filesFrom: root })
  stands.push(fixers)
  fixers.wear("sess-1", [{ kind: COMMITS_ONLY_REF, id: String(MINE) }])
  await fixers.tick()
  await fixers.reports.committed("sess-1", { pr: MINE, head: PREPARED_HEAD })
  fixers.worker("sess-1", "resting")
  await fixers.tick()
  const [pass] = startsOf(fixers)
  expect(pass).toMatchObject({ pr: MINE, goal: `Second pass on PR #${MINE}` })
  await fixers.reports.secondPass(pass!.session, { pr: MINE, head: PREPARED_HEAD, land: true })
  fixers.worker(pass!.session, "resting")
  await fixers.tick()
  expect(fixers.happened.flatMap((event) => (event.kind === "gitPushed" ? [event.local] : []))).toEqual([PREPARED_HEAD])
  const reviewers = await tendOf({ switches: SWITCHED_ON, prs: [OLD_PRS[0]!, { ...OLD_PRS[1]!, remembered: { session: { id: "sess-2", state: "running", role: "review" } } }] }, { side: REVIEWERS, filesFrom: root })
  stands.push(reviewers)
  await reviewers.tick()
  await reviewers.reports.review("sess-2", { pr: THEIRS })
  await reviewers.tick()
  expect(reviewers.happened.filter((event) => event.kind === "posted").map((event) => event.kind === "posted" && event.pr)).toEqual([THEIRS])
  expect(fixers.happened.some((event) => event.kind === "posted")).toBe(false)
})
