import { describe, expect, test } from "bun:test"

import { garden } from "tend/testing"

import { NO_BUILDS, type HandIn, type Verdict, type VerdictKind } from "./builds"
import { approvedChange } from "./review"
import { stageWords } from "./shown"
import { stageOf, type BuilderOf, type Stage } from "./work"

const SENSOR = "backlog/shelf-lights/issues/20-motion-sensor.md"

const BASE = "3333333333333333333333333333333333333333"

const FIX = "4444444444444444444444444444444444444444"

const FENNEL = "t-fennel"

const handInOf = (round: number, patch: string): HandIn => ({ builder: FENNEL, path: SENSOR, briefed: "b", commit: FIX, base: BASE, patch, round, at: round })

const verdictOf = (round: number, verdict: VerdictKind, patch: string): Verdict => ({ builder: FENNEL, round, verdict, words: "Words.", reviewer: String(SORREL_ID), reviewerName: "Sorrel", commit: FIX, patch, at: round })

const SORREL_ID = garden({ toolkits: [], roles: [] }).home

const SORREL: BuilderOf = (tendy) => (tendy === String(SORREL_ID) ? { id: SORREL_ID, name: "Sorrel" } : null)

const NOBODY: BuilderOf = () => null

describe("the stage of a build, derived", () => {
  const handIns = [[], [handInOf(1, "p")], [handInOf(1, "p"), handInOf(2, "q")], [handInOf(1, "p"), handInOf(2, "q"), handInOf(3, "r")]] as const
  const verdicts = ["none", "approved", "changes asked"] as const
  const living = [SORREL, NOBODY] as const
  const stagesOf = (all: readonly HandIn[], verdict: (typeof verdicts)[number], reviewer: BuilderOf): Stage => {
    const newest = all.at(-1)
    const earlier = all.slice(0, -1).map((one) => verdictOf(one.round, "changes asked", one.patch))
    const kept = newest === undefined || verdict === "none" ? earlier : [...earlier, verdictOf(newest.round, verdict, newest.patch)]
    const reviews = newest === undefined ? [] : [{ kind: "started" as const, builder: FENNEL, round: newest.round, n: 1, at: 0, tendy: String(SORREL_ID) }]
    return stageOf({ ...NO_BUILDS, handIns: all, verdicts: kept, reviews }, FENNEL, reviewer)
  }

  test("every combination of hand-ins, verdict and living Reviewer gives exactly one stage, and each the one its facts say", () => {
    const seen = handIns.flatMap((all) => verdicts.flatMap((verdict) => living.map((reviewer) => [all.length, verdict, reviewer === SORREL, stagesOf(all, verdict, reviewer)] as const)))
    const word = ([count, verdict, alive, stage]: (typeof seen)[number]): string => `${count} ${verdict} ${alive ? "living" : "none"}: ${stageWords("Fennel", 0, stage, 0)}`
    expect(seen.map(word)).toEqual([
      "0 none living: Fennel builds it · 1 min",
      "0 none none: Fennel builds it · 1 min",
      "0 approved living: Fennel builds it · 1 min",
      "0 approved none: Fennel builds it · 1 min",
      "0 changes asked living: Fennel builds it · 1 min",
      "0 changes asked none: Fennel builds it · 1 min",
      "1 none living: Sorrel reviews Fennel's work · round 1",
      "1 none none: Handed in by Fennel; a Reviewer is starting · round 1",
      "1 approved living: Approved by Sorrel · round 1",
      "1 approved none: Approved by Sorrel · round 1",
      "1 changes asked living: Fennel fixes what Sorrel asked · round 2",
      "1 changes asked none: Fennel fixes what Sorrel asked · round 2",
      "2 none living: Sorrel reviews Fennel's work · round 2",
      "2 none none: Handed in by Fennel; a Reviewer is starting · round 2",
      "2 approved living: Approved by Sorrel · round 2",
      "2 approved none: Approved by Sorrel · round 2",
      "2 changes asked living: Fennel fixes what Sorrel asked · round 3",
      "2 changes asked none: Fennel fixes what Sorrel asked · round 3",
      "3 none living: Sorrel reviews Fennel's work · round 3",
      "3 none none: Handed in by Fennel; a Reviewer is starting · round 3",
      "3 approved living: Approved by Sorrel · round 3",
      "3 approved none: Approved by Sorrel · round 3",
      "3 changes asked living: Sorrel asked for changes a third time, the most a Builder gets",
      "3 changes asked none: Sorrel asked for changes a third time, the most a Builder gets",
    ])
    expect(seen.filter(([, , , stage]) => stage.kind === "fixing" && stage.last).map(([count]) => count)).toEqual([3, 3])
  })
})

describe("the bound counts verdicts asking for changes", () => {
  const lastAfter = (said: readonly VerdictKind[]): boolean => {
    const all = said.map((_, index) => handInOf(index + 1, `p${index}`))
    const stage = stageOf({ ...NO_BUILDS, handIns: all, verdicts: said.map((one, index) => verdictOf(index + 1, one, `p${index}`)) }, FENNEL, NOBODY)
    return stage.kind === "fixing" && stage.last
  }

  test("approved rounds count for nothing; the third verdict asking for changes is the last, however many rounds came before", () => {
    expect([
      lastAfter(["approved", "approved", "changes asked"]),
      lastAfter(["changes asked", "approved", "changes asked"]),
      lastAfter(["changes asked", "approved", "approved", "changes asked", "changes asked"]),
      lastAfter(["approved", "approved", "approved", "approved", "changes asked"]),
    ]).toEqual([false, false, true, false])
  })
})

describe("approvedChange, the seam the landing calls", () => {
  const approved = { ...NO_BUILDS, handIns: [handInOf(1, "p")], verdicts: [verdictOf(1, "approved", "p")] }

  test("a rebased commit whose patch is the one approved is approved; an amended one is not, in words", () => {
    expect(approvedChange(approved, FENNEL, "p")).toEqual({ kind: "approved", round: 1 })
    expect(approvedChange(approved, FENNEL, "amended")).toEqual({ kind: "not approved", why: "this change is not the one Sorrel approved in round 1: take the closing commit off, hand in the fix with upkeep.handIn, and close the ticket again once it is approved" })
  })

  test("no hand-in, no verdict yet, changes asked, and an approval followed by a newer hand-in are each not approved, in words", () => {
    const answers = [
      approvedChange(NO_BUILDS, FENNEL, "p"),
      approvedChange({ ...NO_BUILDS, handIns: [handInOf(1, "p")] }, FENNEL, "p"),
      approvedChange({ ...NO_BUILDS, handIns: [handInOf(1, "p")], verdicts: [verdictOf(1, "changes asked", "p")] }, FENNEL, "p"),
      approvedChange({ ...approved, handIns: [handInOf(1, "p"), handInOf(2, "q")] }, FENNEL, "p"),
    ]
    expect(answers).toEqual([
      { kind: "not approved", why: "nothing was handed in for review: hand in your work with upkeep.handIn, and land once a Reviewer approves it" },
      { kind: "not approved", why: "round 1 has no verdict yet: end your turn, as the verdict comes by mail, and land once it approves" },
      { kind: "not approved", why: "Sorrel asked for changes in round 1: fix them, hand in again, and land once a Reviewer approves" },
      { kind: "not approved", why: "round 2 has no verdict yet: end your turn, as the verdict comes by mail, and land once it approves" },
    ])
  })
})
