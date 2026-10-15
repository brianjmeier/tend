import { beforeAll, describe, expect, test } from "bun:test"

import { factsOf, mergedFactsOf, type GitHubFacts, type PullNode, type Who } from "./facts"
import { lanes, settle, type Lane } from "./lanes"
import { asSeenBy } from "./lib/lanes/lane"
import { blindSpotsOf, check, movedPathsOf, pinnedReadsOf, sampleOf, type Model, type Verdict } from "./lib/rules-engine/check"
import { emptyMemory, hasLandedAt, presses, remember } from "./lib/lanes/memory"
import { rule, wait } from "./lib/rules-engine/rules"
import type { PullRequest } from "./memory"
import { ME, mineModel, theirsModel, type Code, type Mine, type Seen, type Theirs } from "./testing/model"
import { fixRequirement, laneNamed, mineProperties, theirsProperties } from "./testing/properties"
import { doesOweFix, isHandledAtHead } from "./rules"
import { begin, emptyLedger } from "./lib/rules-engine"
import { pullsOf } from "./testing/board"
import { countingLedger } from "./testing/ledger"
import { DEV, headOf, NOW } from "./testing/world"
import { rowOf } from "./view"
import { NO_PROJECTS } from "./lib/inbox"
import { traceRule } from "./lib/rules-engine/trace"

const TODAY: Code = { factsOf, mergedFactsOf, settle, lanes, remember, presses, emptyMemory, asSeenBy }

const NOT_FIXED_AT_HEAD_BEFORE_D52E9E09 = rule<PullRequest>("isNotFixedAtHead", "handled at this head", (pr) =>
  pr.memory.pressed || pr.gh.dequeued !== null || !isHandledAtHead(pr) || (pr.gh.isCiFailing && hasLandedAt(pr.memory, pr.gh.head, "fix")))
const withRule = (replacement: Lane["rules"][number]): Lane[] =>
  lanes.map((lane) => lane.name === "fix" ? { ...lane, rules: [...lane.rules, replacement] } : lane)
const factsReadingBaseRefOid = (node: PullNode, who: Who): GitHubFacts => ({ ...factsOf(node, who), baseHead: node.baseRefOid })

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

let today: Verdict<Mine>[]
let theirs: Verdict<Theirs>[]
beforeAll(async () => {
  today = check(await mineModel(TODAY), mineProperties(TODAY, PRESS_HOLDS_FIX))
  theirs = check(await theirsModel(TODAY), theirsProperties(TODAY, PRESS_HOLDS_REVIEW))
}, 30_000)

describe("#3662: a conflict main's move brings to a head the fixer pushed", () => {
  test("today's lanes wake the fixer for it", () => {
    expect(named(today, "no silent stall (fix)").violations.map(({ state }) => state)).not.toContainEqual(PR_3662)
  })

  test("the head rule as it stood before d52e9e09 leaves it 'handled at this head', silently", async () => {
    const before = check(await mineModel(RULES_BEFORE_D52E9E09), mineProperties(RULES_BEFORE_D52E9E09, PRESS_HOLDS_FIX))
    expect(named(before, "no silent stall (fix)").violations).toContainEqual({ state: PR_3662, why: `owes a fix newer than its last word, refused by isNotFixedAtHead ("handled at this head")` })
  }, 30_000)

  test("reading the PR's old base ref as its current tip loses a rebase obligation when main moves", async () => {
    const model = await mineModel(READ_BEFORE_D52E9E09)
    expect(named(check(model, mineProperties(READ_BEFORE_D52E9E09, PRESS_HOLDS_FIX)), "no silent stall (fix)").violations.map(({ state }) => state)).toContainEqual(PR_BASE_MUTATION)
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

  test("its findings reach a fixer on a draft or a ready PR, Fixing on or off, and an approval never reviews again unpressed", () => {
    expect(named(today, "findings reach a fixer (self-review)").checked).toBeGreaterThan(100)
    expect(named(today, "findings reach a fixer (self-review)").violations).toEqual([])
    expect(named(today, "an approval rests (self-review)").checked).toBeGreaterThan(100)
    expect(named(today, "an approval rests (self-review)").violations).toEqual([])
  })

  test("gating it on GitHub's owed-fix facts instead of the ledger stalls it silently", async () => {
    const gated = check(await mineModel(SELF_REVIEW_GATED_ON_FIX_FACTS), mineProperties(SELF_REVIEW_GATED_ON_FIX_FACTS, PRESS_HOLDS_FIX))
    expect(named(gated, "no silent stall (self-review)").violations).toContainEqual({ state: PR_FIXER_SAID_NOTHING, why: `a PR of his owes no fix, yet self-review refused by hasNoFixOwed ("fix owed")` })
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
    const moved = movedPathsOf(model, sampleOf(model, stride), view)
    const reads = new Map(lane.rules.map(rule => [rule.name, new Set<string>()]))
    for (const state of sampleOf(model, stride)) {
      const subject = view(model.concrete(state))
      for (const rule of lane.rules) for (const read of traceRule(rule, subject, ME).reads) reads.get(rule.name)!.add(read.path)
    }
    return Object.fromEntries(pinnedReadsOf(reads, moved))
  }
  const ONE_SIDE = { isCaughtUp: ["readAt"], isNotMuted: ["gh.head"], isNotGivenUp: ["gh.head", "memory.failedRetryable"] }

  test("the fix and self-review lanes pin the input, read time, author, head and a failure waking cannot fix", async () => {
    const model = await mineModel(TODAY)
    expect(pinnedOf(model, laneNamed(TODAY, "fix"), 997)).toEqual({ ...ONE_SIDE, isMine: ["gh.author", "input"], isFixable: ["gh.head", "memory.asked"], doesOweFix: ["gh.commentedReviewsAtHead", "gh.head", "gh.isApproved", "gh.standaloneReviewCommentsAtHead", "input", "memory.acted.rebase", "memory.asked"], isParentNotOwingFix: ["input"], isAllowed: ["gh.head", "memory.acted.rebase"] })
    expect(pinnedOf(model, laneNamed(TODAY, "self-review"), 997)).toEqual({ ...ONE_SIDE, isProviderUp: ["providerWallUntil", "readAt"], isMine: ["gh.author", "input"], hasNoHeldFix: ["gh.head"], hasNoDraftAtHead: ["gh.head"] })
  }, 30_000)

  test("the review lane likewise", async () => {
    const model = await theirsModel(TODAY)
    expect(pinnedOf(model, laneNamed(TODAY, "review"), 41)).toEqual({ ...ONE_SIDE, isProviderUp: ["providerWallUntil", "readAt"], isNotMine: ["gh.author", "input"], hasNoDraftAtHead: ["gh.head"], isNotReviewedAtHead: ["gh.head"], isReviewWanted: ["input", "memory.instruction"], isNotClaimedByAnother: ["input"] })
  })
})

describe("the board's reading of the ledger", () => {
  test("one tick enumerates the ledger three times per PR: fix, review and verdict", () => {
    const prs = pullsOf({ now: NOW, prs: [
      { number: 1, author: DEV, ci: "failing" },
      { number: 2, author: DEV, ci: "green", myReviewAt: headOf(2) },
      { number: 3, requestedReviewers: [DEV] },
      { number: 4, myReviewAt: headOf(4), rereviewAsks: [{ id: "ask-4", by: "reviewer-alpha", words: `@${DEV} re-review`, at: Date.parse(NOW) }] },
      { number: 5, isApprovalShort: true, remembered: { fix: { state: "running", sessionId: "w-5", heldBy: "w-6" } } },
    ] })
    const { ledger, counted } = countingLedger(begin(emptyLedger(), { route: "pr:1:fix", scope: headOf(1), ids: [`ci:${headOf(1)}`] }).state)
    for (const pr of prs) rowOf(pr, DEV, { fixing: "on", reviewing: "on" }, Date.parse(NOW), ledger, NO_PROJECTS, () => null, null)
    expect(counted.reads).toBe(3 * prs.length)
  })
})
