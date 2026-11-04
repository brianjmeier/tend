import { afterEach, expect, test } from "bun:test"

import { emptyLedger } from "../rules-engine"
import { ALL_LANES as lanes } from "./second-pass"
import { EMPTY_MEMORY, NO_CLIMB, type PullRequest } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"
import { explainPr } from "./policy"
import { fixBrief } from "./briefs"
import { factsOf } from "./testing/board"
import { tendOf, type Tend } from "./testing/tend"
import { DEV, ME, NOW, type World, type WorldPull } from "./testing/world"

const n = 4155
const REBASED = "e".repeat(40)

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const standing = async (world: World) => {
  const tend = await tendOf(world)
  stands.push(tend)
  return tend
}
const fixers = (tend: Tend) => tend.happened.filter((event) => event.kind === "started" && event.goal.startsWith("Fix PR"))
const draft = (over: Partial<WorldPull> = {}): WorldPull => ({ number: n, author: ME, isDraft: true, ci: "green", reviewBot: "reviewedHead", ...over })
const subject = (pull: WorldPull, over: Partial<PullRequest> = {}): PullRequest => ({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS, ...over })
const fixDecisionOf = (pr: PullRequest) => explainPr(pr, DEV, emptyLedger(), lanes, { fixing: "on", reviewing: "off" }).lanes.fix.decision

test("a conflicting draft with Auto-fix on starts a fixer whose brief is a rebase-only pass that leaves review, CI and draft alone", async () => {
  const tend = await standing({ switches: { fixing: "on" }, prs: [draft({ hasConflicts: true, ci: "failing", threads: [{ by: "reviewer-alpha" }] })] })
  await tend.tick()
  const [fixer] = fixers(tend)
  const goal = fixer?.kind === "started" ? fixer.goal : ""
  expect(fixer).toMatchObject({ pr: n })
  expect(goal).toContain("rebase-only pass on a draft")
  expect(goal).toContain("CONFLICTING")
  expect(goal).toContain("Do not address review threads or CI, and do not mark it ready.")
  expect(goal).not.toContain("CI is failing")
  expect(goal).not.toContain("review threads await your reply")
})

test("a rebased draft that no longer conflicts owes nothing more, and stays a draft", async () => {
  const tend = await standing({ switches: { fixing: "on" }, prs: [draft({ hasConflicts: true, ci: "failing" })] })
  await tend.tick()
  expect(fixers(tend)).toHaveLength(1)
  tend.github(n, { head: REBASED, hasConflicts: false, ci: "failing" })
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: REBASED })
  await tend.refresh()
  await tend.tick()
  await tend.tick()
  expect(fixers(tend)).toHaveLength(1)
  expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([])
})

test("a draft that does not conflict starts no fixer, whatever its review feedback or CI owes", async () => {
  const tend = await standing({ switches: { fixing: "on" }, prs: [draft({ ci: "failing", changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha" }] })] })
  await tend.tick()
  expect(fixers(tend)).toEqual([])
})

test("a conflicting draft starts no fixer with Auto-fix off, or muted", async () => {
  for (const world of [
    { switches: { fixing: "off" as const }, prs: [draft({ hasConflicts: true })] },
    { switches: { fixing: "on" as const }, prs: [draft({ hasConflicts: true, remembered: { muted: true } })] },
  ]) {
    const tend = await standing(world)
    await tend.tick()
    expect(fixers(tend)).toEqual([])
  }
})

test("a conflicting draft leased elsewhere waits for its lease", () => {
  const leased = subject(draft({ hasConflicts: true }), { heldElsewhere: { holder: { kind: "session", id: "sess-other", name: "golden-stork" }, verbs: [], since: NOW } })
  expect(fixDecisionOf(leased)).toMatchObject({ kind: "refused", name: "isLeasedHere" })
})

test("a conflicting draft stacked on a parent that owes a fix waits for its parent", () => {
  const parent = subject({ number: 4150, author: ME, branch: "b/parent", ci: "failing" })
  const child = subject(draft({ hasConflicts: true, base: "b/parent" }), { parent })
  expect(fixDecisionOf(child)).toMatchObject({ kind: "refused", name: "isParentNotOwingFix" })
  expect(fixDecisionOf({ ...child, parent: subject({ number: 4150, author: ME, branch: "b/parent" }) })).toEqual({ kind: "start" })
})

test("a conflicting draft's rebase is committed for the station to push, ADR or not, never pushed by the fixer", () => {
  for (const isAdr of [true, false]) {
    const brief = fixBrief(subject(draft({ hasConflicts: true, isAdr })), DEV)
    expect(brief).toContain("a rebase-only pass on a draft")
    expect(brief).toContain("Do not push: the station pushes after a second pass reads your work.")
    expect(brief).not.toContain("--force-with-lease")
  }
})
