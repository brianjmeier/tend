import { describe, expect, test } from "bun:test"

import { APPROVED, earlierRoundWords, isApprovedIn, isRoundOwed, loopHeadline, MAX_ROUNDS, needsChangesLine, reviseOrAsk, roundsIn, stageOf, type LoopFacts, type LoopNouns, type Stage } from "."

const PR: LoopNouns = { subject: "PR", review: "self-review" }
const TICKET: LoopNouns = { subject: "ticket", review: "spec review" }

const facts = (changes: Partial<LoopFacts>): LoopFacts => ({ hasQuestion: false, isReviewing: false, hasFindings: false, isApproved: false, rounds: 0, ...changes })

const STAGE_CASES: readonly { readonly stage: Stage; readonly facts: LoopFacts }[] = [
  { stage: "asking", facts: facts({ hasQuestion: true, isReviewing: true, hasFindings: true }) },
  { stage: "reviewing", facts: facts({ isReviewing: true, isApproved: true }) },
  { stage: "out-of-rounds", facts: facts({ hasFindings: true, rounds: MAX_ROUNDS }) },
  { stage: "revising", facts: facts({ hasFindings: true, rounds: 1 }) },
  { stage: "approved", facts: facts({ isApproved: true, rounds: 2 }) },
  { stage: "waiting", facts: facts({ rounds: 1 }) },
]

describe("the stage of a revision loop", () => {
  for (const { stage, facts } of STAGE_CASES) {
    test(`reads ${stage}`, () => {
      expect(stageOf(facts)).toBe(stage)
    })
  }
})

describe("what a row says in each stage", () => {
  const said = (stage: Stage) => ({ stage, rounds: 2, findings: 3 })

  test("a PR and a ticket say the same words around their own review noun, in every stage", () => {
    for (const { stage } of STAGE_CASES) {
      const shape = (nouns: LoopNouns) => loopHeadline(nouns, said(stage)).replace(nouns.review, "<review>")
      expect(shape(TICKET)).toBe(shape(PR))
    }
  })

  test("a PR reads exactly as its rows always have", () => {
    expect(loopHeadline(PR, { stage: "reviewing", rounds: 0, findings: 0 })).toBe("self-review · round 1 of 3")
    expect(loopHeadline(PR, { stage: "revising", rounds: 2, findings: 1 })).toBe("self-review · round 2 of 3 · 1 finding open")
    expect(loopHeadline(PR, { stage: "revising", rounds: 2, findings: 3 })).toBe("self-review · round 2 of 3 · 3 findings open")
  })

  test("a ticket's spec review reads the same shape", () => {
    expect(loopHeadline(TICKET, { stage: "reviewing", rounds: 1, findings: 0 })).toBe("spec review · round 2 of 3")
    expect(loopHeadline(TICKET, { stage: "revising", rounds: 1, findings: 2 })).toBe("spec review · round 1 of 3 · 2 findings open")
    expect(loopHeadline(TICKET, { stage: "out-of-rounds", rounds: 3, findings: 2 })).toBe("spec review · out of rounds · 2 findings open")
  })
})

describe("rounds", () => {
  test("a round is one assignment's credit, however many obligations it carried", () => {
    expect(roundsIn([{ assignmentId: "1", scope: "a" }, { assignmentId: "1", scope: "a" }, { assignmentId: "2", scope: "b" }])).toBe(2)
  })

  test("the last credit decides whether the loop is approved", () => {
    expect(isApprovedIn([{ assignmentId: "1", scope: "a" }, { assignmentId: "2", scope: APPROVED }])).toBe(true)
    expect(isApprovedIn([{ assignmentId: "1", scope: APPROVED }, { assignmentId: "2", scope: "a" }])).toBe(false)
    expect(isApprovedIn([])).toBe(false)
  })

  test("a round is owed until approved or out of rounds", () => {
    expect(isRoundOwed({ approved: false, rounds: MAX_ROUNDS - 1 })).toBe(true)
    expect(isRoundOwed({ approved: true, rounds: 0 })).toBe(false)
    expect(isRoundOwed({ approved: false, rounds: MAX_ROUNDS })).toBe(false)
  })
})

describe("the words both briefs share", () => {
  test("an earlier round lists its findings and the since-line when there is one", () => {
    expect(earlierRoundWords("lead", ["a", "b"], null)).toBe("lead\n- a\n- b")
    expect(earlierRoundWords("lead", ["a"], "since")).toBe("lead\n- a\nsince")
  })

  test("changes needed names the review and the subject", () => {
    expect(needsChangesLine(PR, "#12 at head abc1234")).toBe("Self-review of PR #12 at head abc1234 needs changes:")
    expect(needsChangesLine(TICKET, "THE-5")).toBe("Spec review of ticket THE-5 needs changes:")
  })

  test("a drastic change is asked about, in the station's own way", () => {
    expect(reviseOrAsk("ask X")).toBe("If addressing the findings would change the scope or design of the solution drastically, do not do it: ask X.")
  })
})
