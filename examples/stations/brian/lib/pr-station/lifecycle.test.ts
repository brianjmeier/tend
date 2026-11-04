import { NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"
import { expect, test } from "bun:test"

import { complete, emptyLedger, type Assignment, type Ledger } from "../rules-engine"
import { captureAssignment } from "../lanes/bridge"
import { asSeenBy } from "../lanes/lane"
import { remember } from "../lanes/memory"
import { fixLane } from "./lanes"
import { EMPTY_MEMORY, type LaneName, type Memory, type PullRequest, type Review } from "./memory"
import { assignmentOf, standingOf } from "./policy"
import { factsOf } from "./testing/board"
import { NOW } from "./testing/world"

type World = { head: 0 | 1; base: 0 | 1; conflict: boolean; ci: boolean; review: 0 | 1 | 2; thread: 0 | 1 | 2; drop: 0 | 1 | 2 }
type State = { world: World; memory: Memory; ledger: Ledger; running: Assignment | null; failure: string | null }
type Event = "conflict" | "ci" | "review" | "thread" | "drop" | "base" | "push" | "tick" | "nothing" | "pushed"
const EVENTS: readonly Event[] = ["conflict", "ci", "review", "thread", "drop", "base", "push", "tick", "nothing", "pushed"]
const HEADS = ["a".repeat(40), "b".repeat(40)] as const
const BASES = ["c".repeat(40), "d".repeat(40)] as const
const NEXT_STAGE = [1, 2, 0] as const
const SESSION = { id: "fixer", running: true, heldBy: null, checkout: "/clones/pr", startedAt: 0, lastActiveAt: 0 }
const QUIET: State = { world: { head: 0, base: 0, conflict: false, ci: false, review: 0, thread: 0, drop: 0 }, memory: EMPTY_MEMORY, ledger: emptyLedger(), running: null, failure: null }

const pullOf = (state: State): PullRequest => {
  const { world } = state
  const pull = {
    number: 1, author: "me", head: HEADS[world.head], baseHead: BASES[world.base],
    hasConflicts: world.conflict && (world.head + world.base) % 2 === 1,
    ci: world.ci ? "failing" as const : "green" as const,
    reviewBot: "reviewedHead" as const,
    changeRequestsAtHead: world.review === 0 ? [] : [{ id: `review-${world.review}`, by: "reviewer-alpha" }],
    threads: world.thread === 0 ? [] : [{ by: "reviewer-alpha", id: "thread-1", lastId: `comment-${world.thread}` }],
    ...(world.drop === 0 ? {} : { dequeuedReason: "checks failed", dequeuedEventId: `drop-${world.drop}` }),
  }
  return { gh: factsOf(pull, { prs: [pull], now: NOW }), memory: state.memory, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS, readAt: 100 }
}
const assessmentOf = (state: State) => standingOf(asSeenBy<PullRequest, Review, LaneName>(pullOf(state), "fix", "on"), "fix", "brian", state.ledger, fixLane.rules)
const keyOf = (state: State) => JSON.stringify([
  state.world, Object.entries(state.memory.handled), state.memory.sessions.fix?.running ?? false,
  state.running?.ids ?? [], [...new Set(state.ledger.receipts.map((receipt) => `${receipt.scope}:${receipt.id}`))].sort(), state.failure,
])
const changed = (state: State, world: World): State => ({ ...state, world })
const report = (state: State, pushed: boolean, snapshot: boolean): State => {
  const assignment = state.running
  if (assignment === null || (pushed && state.world.head === 1)) return state
  const pr = pullOf(state)
  const scope = pushed ? HEADS[1] : pr.gh.head
  let ledger = complete(state.ledger, { route: assignment.route, assignmentId: assignment.id, scope })
  if (snapshot) {
    const arrived = assessmentOf(state).outstanding.map((entry) => entry.id)
    if (arrived.length > 0) {
      const late = captureAssignment(ledger, { route: assignment.route, scope, ids: arrived })
      ledger = complete(late.engine, { route: late.assignment.route, assignmentId: late.assignment.id, scope })
    }
  }
  const credited = ledger.receipts.filter((receipt) => receipt.scope === scope && !state.ledger.receipts.some((old) => old.assignmentId === receipt.assignmentId && old.id === receipt.id && old.scope === receipt.scope))
  const foreign = credited.filter((receipt) => !assignment.ids.includes(receipt.id))
  const memory = remember(state.memory, { kind: "handled", session: { ...SESSION, running: false }, stamp: scope, by: "fix", sourceVersion: pr.gh.baseHead }, "fix")
  const world = pushed ? { ...state.world, head: 1 as const, ci: false, review: 0 as const, drop: 0 as const } : state.world
  return { world, memory, ledger, running: null, failure: foreign.length === 0 ? null : `credited unassigned ${foreign.map((entry) => entry.id).join(" ")}` }
}
const step = (state: State, event: Event, snapshot: boolean): State => {
  const world = state.world
  switch (event) {
    case "conflict": return changed(state, { ...world, conflict: !world.conflict })
    case "ci": return changed(state, { ...world, ci: !world.ci })
    case "review": return changed(state, { ...world, review: NEXT_STAGE[world.review] })
    case "thread": return changed(state, { ...world, thread: NEXT_STAGE[world.thread] })
    case "drop": return changed(state, { ...world, drop: NEXT_STAGE[world.drop] })
    case "base": return changed(state, { ...world, base: world.base === 0 ? 1 : 0 })
    case "push": return world.head === 1 ? state : changed(state, { ...world, head: 1, ci: false, review: 0, drop: 0 })
    case "nothing": return report(state, false, snapshot)
    case "pushed": return report(state, true, snapshot)
    case "tick": {
      if (state.running !== null) return state
      const pr = pullOf(state)
      const observed = assessmentOf(state)
      if (observed.decision.kind !== "start") return state
      const proposed = assignmentOf(pr, "fix", "brian", state.ledger, fixLane.rules)
      if (proposed === null) return { ...state, failure: "start without an obligation" }
      const begun = captureAssignment(state.ledger, proposed)
      const memory = remember(state.memory, { kind: "started", relayed: null, session: SESSION, stamp: pr.gh.head }, "fix")
      return { ...state, memory, ledger: begun.engine, running: begun.assignment }
    }
  }
}
const judged = (state: State): State => {
  if (state.failure !== null || state.running !== null) return state
  const evaluation = assessmentOf(state)
  if (evaluation.outstanding.length === 0 || evaluation.decision.kind === "start") return state
  return { ...state, failure: `owed work stalled: ${evaluation.outstanding.map((entry) => entry.id).join(" ")}` }
}
type Found = { states: number; violations: { path: string; why: string }[] }
const explore = (depth: number, snapshot: boolean): Found => {
  const seen = new Set([keyOf(QUIET)])
  const violations: Found["violations"] = []
  let frontier = [{ state: QUIET, path: "" }]
  for (let level = 0; level < depth; level += 1) {
    const next: typeof frontier = []
    for (const { state, path } of frontier) for (const event of EVENTS) {
      const moved = judged(step(state, event, snapshot))
      const key = keyOf(moved)
      if (seen.has(key)) continue
      seen.add(key)
      const sequence = `${path} ${event}`.trim()
      if (moved.failure !== null) violations.push({ path: sequence, why: moved.failure })
      else next.push({ state: moved, path: sequence })
    }
    if (seen.size > 250_000) throw new Error(`Sequence walk exceeded 250000 states at depth ${level + 1}`)
    frontier = next
  }
  return { states: seen.size, violations }
}

test("bounded event sequences never lose work that arrived mid-run or repeat already-handled obligations", () => {
  const found = explore(10, false)
  expect(found.states).toBeGreaterThan(40_000)
  expect(found.violations).toEqual([])
}, 20_000)

test("the sequence walk catches a reporter that credits a snapshot instead of its captured assignment", () => {
  const found = explore(4, true)
  expect(found.violations.map((entry) => entry.path)).toContain("ci tick review nothing")
})
