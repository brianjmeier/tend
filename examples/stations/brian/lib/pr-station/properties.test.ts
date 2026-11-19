import { beforeAll, describe, expect, test } from "bun:test"

import { factsOf, mergedFactsOf, type GitHubFacts, type PullNode, type Who } from "./facts"
import { settle, type Lane } from "./lanes"
import { ALL_LANES as lanes } from "./second-pass"
import { asSeenBy } from "../lanes/lane"
import { blindSpotsOf, check, type Property, movedPathsOf, pinnedReadsOf, sampleOf, type Model, type Verdict } from "../rules-engine/check"
import { emptyMemory, hasLandedAt, presses, remember } from "../lanes/memory"
import { rule, wait } from "../rules-engine/rules"
import type { PullRequest } from "./memory"
import { ME, mineModel, theirsModel, type Code, type Mine, type Seen, type Theirs } from "./testing/model"
import { fixRequirement, laneNamed, mineProperties, noSilentFixStall, noSilentSelfReviewStall, theirsProperties } from "./testing/properties"
import { doesOweFix, isHandledAtHead } from "./rules"
import { begin, emptyLedger } from "../rules-engine"
import { pullsOf } from "./testing/board"
import { countingLedger } from "./testing/ledger"
import { DEV, headOf, NOW } from "./testing/world"
import { NO_FILING, rowOf } from "./view"
import { progressOf, type ProgressKind } from "./progress"
import { stepOf } from "./ladder"
import { NO_LADDER } from "./memory"
import { traceRule } from "../rules-engine/trace"

const TODAY: Code = { factsOf, mergedFactsOf, settle, lanes, remember, presses, emptyMemory, asSeenBy }

const NOT_FIXED_AT_HEAD_BEFORE_D52E9E09 = rule<PullRequest>("isNotFixedAtHead", "handled at this head", (pr) =>
  pr.memory.pressed || pr.gh.dequeued !== null || !isHandledAtHead(pr) || (pr.gh.isCiFailing && hasLandedAt(pr.memory, pr.gh.head, "fix")))
const withRule = (replacement: Lane["rules"][number]): Lane[] =>
  lanes.map((lane) => lane.name === "fix" ? { ...lane, rules: [...lane.rules, replacement] } : lane)
const factsReadingBaseRefOid = (node: PullNode, who: Who): GitHubFacts => ({ ...factsOf(node, who, { kind: "not-asked" }), baseHead: node.baseRefOid })

const FIX_FACTS_GATE_SELF_REVIEW = wait<PullRequest>("hasNoFixOwed", "fix owed", (pr, me) => pr.gh.isDraft || !doesOweFix.holds(pr, me))
const SELF_REVIEW_GATED_ON_FIX_FACTS: Code = { ...TODAY, lanes: lanes.map((lane) => lane.name === "self-review" ? { ...lane, rules: [...lane.rules, FIX_FACTS_GATE_SELF_REVIEW] } : lane) }
const PR_FIXER_SAID_NOTHING: Mine = { shape: "open", fixing: "on", press: "none", hold: "none", parent: "none", lastFixWord: "nothing", baseSinceFixWord: "same", conflictRelativeToFixWord: "none", ciRelativeToFixWord: "green", changeRequestRelativeToFixWord: "before", threadsRelativeToFixWord: "none", dequeuedRelativeToFixWord: "none", selfReview: "none" }

const RULES_BEFORE_D52E9E09: Code = { ...TODAY, lanes: withRule(NOT_FIXED_AT_HEAD_BEFORE_D52E9E09) }
const READ_BEFORE_D52E9E09: Code = { ...TODAY, factsOf: factsReadingBaseRefOid }

const PRESS_HOLDS_FIX: ReadonlySet<string> = new Set(["isCaughtUp", "isFixable", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoDraft", "doesOweFix", "isParentNotOwingFix"])
const PRESS_HOLDS_REVIEW: ReadonlySet<string> = new Set(["isCaughtUp", "isOpen", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoDraftAtHead", "isCiGreenToReview", "isReviewWanted"])

const PR_3662: Mine = { shape: "open", fixing: "on", press: "none", hold: "none", parent: "none", lastFixWord: "pushed", baseSinceFixWord: "moved", conflictRelativeToFixWord: "since", ciRelativeToFixWord: "green", changeRequestRelativeToFixWord: "none", threadsRelativeToFixWord: "none", dequeuedRelativeToFixWord: "none", selfReview: "none" }
const PR_BASE_MUTATION: Mine = { ...PR_3662, conflictRelativeToFixWord: "before" }

const named = <A>(verdicts: Verdict<A>[], property: string): Verdict<A> => {
  const verdict = verdicts.find((candidate) => candidate.property === property)
  if (verdict === undefined) throw new Error(`no verdict for ${property}`)
  return verdict
}

const PROGRESS_CLASSES: ReadonlySet<ProgressKind> = new Set(["moving", "waiting", "asking", "landing", "parked", "stalled"])
const ROWS_SHOWN = new Set<string>()
const MOVES_OR_ASKS: Property<Mine, Seen> = {
  name: "moves or asks",
  violation: (state, seen) => {
    if (state.shape === "merged") return null
    const now = seen.pr.readAt ?? 0
    const progress = progressOf(seen.pr, ME, now)
    if (!PROGRESS_CLASSES.has(progress.kind)) return `in no class: ${progress.kind}`
    if (progress.kind !== "stalled") return null
    const stalled = { ...seen.pr, climb: { ...seen.pr.climb, ladder: { ...NO_LADDER, head: seen.pr.gh.head, quietSince: now, stalledSince: now } } }
    if (stepOf(stalled, ME, now).rung === null && progress.asks) return `stalled (${progress.reason}) with no rung to take`
    const shown = `${progress.reason}/${state.fixing}`
    if (ROWS_SHOWN.has(shown)) return null
    ROWS_SHOWN.add(shown)
    const row = rowOf(stalled, ME, { fixing: state.fixing, reviewing: "on" }, now, seen.ledger, NO_FILING, null)
    return row.plate === "stuck" && row.headline.includes(progress.reason) ? null : `stalled (${progress.reason}) but its row reads ${row.plate}: ${row.headline}`
  },
}

let today: Verdict<Mine>[]
let theirs: Verdict<Theirs>[]
beforeAll(async () => {
  today = check(await mineModel(TODAY), [...mineProperties(TODAY, PRESS_HOLDS_FIX), MOVES_OR_ASKS])
  theirs = check(await theirsModel(TODAY), theirsProperties(TODAY, PRESS_HOLDS_REVIEW))
}, 240_000)

describe("#3662: a conflict main's move brings to a head the fixer pushed", () => {
  test("today's lanes wake the fixer for it", () => {
    expect(named(today, "no silent stall (fix)").violations.map(({ state }) => state)).not.toContainEqual(PR_3662)
  })

  test("the head rule as it stood before d52e9e09 leaves it 'handled at this head', silently", async () => {
    const [before] = check(await mineModel(RULES_BEFORE_D52E9E09), [noSilentFixStall(RULES_BEFORE_D52E9E09)])
    expect(before!.violations).toContainEqual({ state: PR_3662, why: `owes a fix newer than its last word, refused by isNotFixedAtHead ("handled at this head")` })
  }, 30_000)

  test("reading the PR's old base ref as its current tip loses a rebase obligation when main moves", async () => {
    const model = await mineModel(READ_BEFORE_D52E9E09)
    const [stall] = check(model, [noSilentFixStall(READ_BEFORE_D52E9E09)])
    expect(stall!.violations.map(({ state }) => state)).toContainEqual(PR_BASE_MUTATION)
    const blind = blindSpotsOf(model, fixRequirement, (seen) => seen.fingerprint)
    expect(blind).toContainEqual({ starts: PR_BASE_MUTATION, holds: { ...PR_BASE_MUTATION, baseSinceFixWord: "same" } })
  }, 30_000)
})

describe("the fix lane today", () => {
  test("new change requests, thread replies and red CI never stall silently", () => {
    expect(named(today, "no silent stall (fix)").checked).toBeGreaterThan(1000)
    expect(named(today, "no silent stall (fix)").violations).toEqual([])
  })

  test("a completed event does not start again without another obligation", () => {
    expect(named(today, "once per obligation (fix)").violations).toEqual([])
  })

  test("receipt identities distinguish all states the fix policy must tell apart", async () => {
    expect(blindSpotsOf(await mineModel(TODAY), fixRequirement, (seen) => seen.fingerprint)).toEqual([])
  })

  test("never starts beside the self-review, decides in every state, and a press is refused only by the rules a press stands behind", () => {
    expect(named(today, "partition").violations).toEqual([])
    expect(named(today, "totality").violations).toEqual([])
    expect(named(today, "press reaches (fix)").violations).toEqual([])
  })
})

describe("the self-review lane today", () => {
  test("a ready PR whose fixer answered nothing is self-reviewed though a change request still stands at its head", () => {
    expect(named(today, "no silent stall (self-review)").checked).toBeGreaterThan(100)
    expect(named(today, "no silent stall (self-review)").violations).toEqual([])
  })

  test("its findings go back to Workers on a draft or a ready PR, Fixing on or off, and an approval never reviews again unpressed", () => {
    expect(named(today, "findings go back to Workers (self-review)").checked).toBeGreaterThan(100)
    expect(named(today, "findings go back to Workers (self-review)").violations).toEqual([])
    expect(named(today, "an approval rests (self-review)").checked).toBeGreaterThan(100)
    expect(named(today, "an approval rests (self-review)").violations).toEqual([])
  })

  test("gating it on GitHub's owed-fix facts instead of the ledger stalls it silently", async () => {
    const [gated] = check(await mineModel(SELF_REVIEW_GATED_ON_FIX_FACTS), [noSilentSelfReviewStall(SELF_REVIEW_GATED_ON_FIX_FACTS)])
    expect(gated!.violations).toContainEqual({ state: PR_FIXER_SAID_NOTHING, why: `a PR of his owes no fix, yet self-review refused by hasNoFixOwed ("fix owed")` })
  }, 30_000)
})

describe("the review lane today", () => {
  test("an author's valid new ask at the same head does not stall after an earlier review", () => {
    expect(named(theirs, "no silent stall (review)").checked).toBeGreaterThan(1000)
    expect(named(theirs, "no silent stall (review)").violations).toEqual([])
  })

  test("reviews each captured obligation once, never beside a fix, and decides every state", () => {
    expect(named(theirs, "once per obligation (review)").violations).toEqual([])
    expect(named(theirs, "partition").violations).toEqual([])
    expect(named(theirs, "totality").violations).toEqual([])
    expect(named(theirs, "press reaches (review)").violations).toEqual([])
  })
})

describe("fidelity: what the lanes read that the model holds still", () => {
  const pinnedOf = <A>(model: Model<A, Seen>, lane: Lane, stride: number) => {
    const view = (seen: Seen) => seen.forLane(lane)
    const sample = [...sampleOf(model, stride)]
    const moved = movedPathsOf(model, sample, view)
    const reads = new Map(lane.rules.map(rule => [rule.name, new Set<string>()]))
    for (const state of sample) {
      const subject = view(model.concrete(state))
      for (const rule of lane.rules) for (const read of traceRule(rule, subject, ME).reads) reads.get(rule.name)!.add(read.path)
    }
    return Object.fromEntries(pinnedReadsOf(reads, moved))
  }
  const ONE_SIDE = { isCaughtUp: ["readAt"], isNotMuted: ["gh.head"], isNotGivenUp: ["gh.head", "memory.refusal"] }

  test("the fix and self-review lanes pin the input, read time, author and head", async () => {
    const model = await mineModel(TODAY)
    expect(pinnedOf(model, laneNamed(TODAY, "fix"), 997)).toEqual({ ...ONE_SIDE, isMine: ["gh.author", "input"], isFixable: ["memory.asked"], isLeasedHere: ["heldElsewhere"], doesOweFix: ["gh.approvals", "gh.commentedReviewsAtHead", "gh.head", "gh.isApproved", "gh.standaloneReviewCommentsAtHead", "input", "memory.acted.rebase", "memory.asked"], isParentNotOwingFix: ["input"], isNotParked: ["memory.parked"], isAllowed: ["gh.head", "memory.acted.rebase"], isBelowBotRoundLimit: ["botRounds.isPaused", "input"] })
    expect(pinnedOf(model, laneNamed(TODAY, "self-review"), 997)).toEqual({ ...ONE_SIDE, isNotHeldByRules: ["lease"], isProviderUp: ["providerWallUntil", "readAt"], isMine: ["gh.author", "input"], hasNoHeldFix: ["gh.head"], hasNoFixInFlight: ["memory.bindings.fix"], hasNoDraftAtHead: ["gh.head"], isNotParked: ["memory.parked"] })
  }, 30_000)

  test("the review lane likewise", async () => {
    const model = await theirsModel(TODAY)
    expect(pinnedOf(model, laneNamed(TODAY, "review"), 41)).toEqual({ ...ONE_SIDE, isProviderUp: ["providerWallUntil", "readAt"], isNotMine: ["gh.author", "input"], hasNoDraftAtHead: ["gh.head"], isNotReviewedAtHead: ["gh.head"], isReviewWanted: ["input"], isNotClaimedByAnother: ["input"], isNotParked: ["memory.parked"] })
  }, 30_000)
})

describe("the board's reading of the ledger", () => {
  test("a board of any size enumerates one ledger once, not once per PR and lane", () => {
    const prs = pullsOf({ now: NOW, prs: [
      { number: 1, author: DEV, ci: "failing" },
      { number: 2, author: DEV, ci: "green", myReviewAt: headOf(2) },
      { number: 3, requestedReviewers: [DEV] },
      { number: 4, myReviewAt: headOf(4), rereviewAsks: [{ id: "ask-4", by: "reviewer-alpha", words: `@${DEV} re-review`, at: Date.parse(NOW) }] },
      { number: 5, isApprovalShort: true, remembered: { fix: { state: "running", sessionId: "w-5", heldBy: "w-6" } } },
    ] })
    const { ledger, counted } = countingLedger(begin(emptyLedger(), { route: "pr:1:fix", scope: headOf(1), ids: [`ci:${headOf(1)}`] }).state)
    for (const pr of prs) rowOf(pr, DEV, { fixing: "on", reviewing: "on" }, Date.parse(NOW), ledger, NO_FILING, null)
    expect(counted.reads).toBe(1)
  })
})

describe("every open PR of Brian's moves or asks", () => {
  test("it is in exactly one progress class, and a stalled one has a ladder rung that applies, or a reason never put to Brian, and a row on Stuck that says why, whatever row it lands in", () => {
    expect(named(today, MOVES_OR_ASKS.name).checked).toBeGreaterThan(1000)
    expect(named(today, MOVES_OR_ASKS.name).violations).toEqual([])
  })
})
