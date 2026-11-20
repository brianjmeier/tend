import { describe, expect, test } from "bun:test"

import { bot, handFacts, HEAD, OLD_HEAD, person, reviewed, TEND, threadOf } from "../github/fixtures"
import type { PrFacts } from "../github/facts"
import { owes, type Owed } from "./owes"
import { DEFAULT_RULINGS } from "./rulings"

const ids = (owed: Owed): readonly string[] => (owed.kind === "owed" ? owed.debts.map((debt) => debt.id) : [])

const followUps = (owed: Owed): readonly string[] => owed.followUps.map((debt) => debt.id)

const SINCE_HEAD = "2026-01-04T09:00:00Z"

const BEFORE_HEAD = "2026-01-04T07:00:00Z"

const unapproved: Partial<PrFacts> = { reviews: [] }

const feedback: Partial<PrFacts> = {
  reviews: [{ ...reviewed("R2", person("kim"), "COMMENTED", HEAD), body: "Why not reuse the timer?" }],
  comments: [{ id: "C1", by: person("kim"), body: "and the docs?", at: SINCE_HEAD }],
  threads: [threadOf("T1", person("kim"), {})],
}

describe("what a pull request owes", () => {
  test("a clean pull request owes nothing", () => {
    expect(owes(handFacts({}), DEFAULT_RULINGS).kind).toBe("nothing")
  })

  test("a merged or closed pull request owes nothing, whatever waits on it, and says which it is", () => {
    const waiting: Partial<PrFacts> = { ...unapproved, ...feedback, mergeable: "CONFLICTING", ci: "red" }
    expect([owes(handFacts({ ...waiting, state: "merged" }), DEFAULT_RULINGS), owes(handFacts({ ...waiting, state: "closed" }), DEFAULT_RULINGS), owes(handFacts(waiting), DEFAULT_RULINGS).kind]).toEqual([
      { kind: "nothing", why: "it is merged", followUps: [] },
      { kind: "nothing", why: "it is closed", followUps: [] },
      "owed",
    ])
  })

  test("a conflict owes a rebase onto its base, red CI a fix, and a change request at the head a fix to its reviewer", () => {
    const owed = owes(handFacts({ ...unapproved, mergeable: "CONFLICTING", ci: "red", reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS)
    if (owed.kind !== "owed") throw new Error("nothing was owed")
    expect(owed.debts.map((debt) => [debt.owes, debt.to])).toEqual([["rebase", "main"], ["fix", "CI"], ["fix", "@kim"]])
  })

  test("without an approval, review comments, comments since the head and open threads are owed", () => {
    expect(ids(owes(handFacts({ ...feedback }), DEFAULT_RULINGS))).toEqual(["comment-review:R2", "comment:C1", "thread:T1"])
  })

  test("while someone other than its author approves it, review comments, comments and threads owe nothing and go to follow-ups (adce76ccc, UPK-214)", () => {
    const owed = owes(handFacts({ ...feedback, reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD), ...(feedback.reviews ?? [])] }), DEFAULT_RULINGS)
    expect(owed.kind).toBe("nothing")
    expect(followUps(owed)).toEqual(["comment-review:R2", "comment:C1", "thread:T1"])
  })

  test("while approved, change requests, red CI and conflicts still owe", () => {
    const owed = owes(handFacts({ mergeable: "CONFLICTING", ci: "red", reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS)
    expect(ids(owed)).toEqual([`conflict:${"c".repeat(40)}`, `ci:${HEAD}`, "change:R2"])
  })

  test("an approved pull request with CI running, one bot comment and one open thread owes nothing (adce76ccc, UPK-214)", () => {
    const owed = owes(handFacts({ ci: "running", comments: [{ id: "C1", by: bot("review-bot"), body: "walkthrough", at: SINCE_HEAD }], threads: [threadOf("T1", person("kim"), {})] }), DEFAULT_RULINGS)
    expect(owed.kind).toBe("nothing")
  })

  test("an approval by its author, by a bot or by Tend's own login moves nothing to follow-ups", () => {
    const approvals = [person("Robin"), bot("merge-bot"), person(TEND), person(`${TEND.toUpperCase()}[bot]`)]
    expect(approvals.map((by) => ids(owes(handFacts({ ...feedback, reviews: [reviewed("R1", by, "APPROVED", HEAD), ...(feedback.reviews ?? [])] }), DEFAULT_RULINGS)).length)).toEqual([3, 3, 3, 3])
  })

  test("a draft GitHub reports CONFLICTING owes only its conflict (d83e05c85, UPK-204)", () => {
    const owed = owes(handFacts({ ...feedback, draft: true, mergeable: "CONFLICTING", ci: "red", reviews: [...(feedback.reviews ?? []), reviewed("R3", person("lee"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS)
    if (owed.kind !== "owed") throw new Error("nothing was owed")
    expect(owed.debts.map((debt) => debt.owes)).toEqual(["rebase"])
    expect(owed.followUps).toEqual([])
  })

  test("a draft that does not conflict owes nothing", () => {
    expect(owes(handFacts({ ...feedback, draft: true, ci: "red" }), DEFAULT_RULINGS).kind).toBe("nothing")
  })

  test("a review bot's standalone comment never makes a fix owed; its formal reviews and inline threads do (report 44)", () => {
    const fromBot = bot("review-bot")
    const owed = owes(
      handFacts({
        ...unapproved,
        comments: [{ id: "C1", by: fromBot, body: "Review failed: rate limited", at: SINCE_HEAD }],
        reviews: [reviewed("R2", fromBot, "CHANGES_REQUESTED", HEAD), { ...reviewed("R3", fromBot, "COMMENTED", HEAD), body: "![P1 Badge] the lock leaks" }],
        threads: [threadOf("T1", fromBot, { openedIn: "CHANGES_REQUESTED" })],
      }),
      DEFAULT_RULINGS,
    )
    expect(ids(owed)).toEqual(["change:R2", "comment-review:R3", "thread:T1"])
  })

  test("a bot's commented review without a blocking badge owes nothing", () => {
    expect(ids(owes(handFacts({ reviews: [{ ...reviewed("R2", bot("review-bot"), "COMMENTED", HEAD), body: "Nitpicks: 3" }] }), DEFAULT_RULINGS))).toEqual([])
  })

  test("a change request at an older head owes no fix: its reviewer owes a look at the new head", () => {
    expect(ids(owes(handFacts({ reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", OLD_HEAD)] }), DEFAULT_RULINGS))).toEqual([])
  })

  test("a comment made before the head, by the author or by Tend owes nothing, and a comment whose time is unknown is not counted", () => {
    const comments = [
      { id: "C1", by: person("kim"), body: "old", at: BEFORE_HEAD },
      { id: "C2", by: person("robin"), body: "mine", at: SINCE_HEAD },
      { id: "C3", by: person(TEND), body: "progress", at: SINCE_HEAD },
      { id: "C4", by: person("kim"), body: "when?", at: null },
    ]
    expect(ids(owes(handFacts({ ...unapproved, comments }), DEFAULT_RULINGS))).toEqual([])
  })

  test("a commented review answered by a later verdict at the head owes nothing", () => {
    const reviews = [{ ...reviewed("R2", person("kim"), "COMMENTED", HEAD), body: "hmm" }, reviewed("R3", person("Kim"), "APPROVED", HEAD)]
    expect(owes(handFacts({ reviews }), { ...DEFAULT_RULINGS, followUpsOnceApproved: false }).kind).toBe("nothing")
  })

  test("a resolved thread, or one its author or Tend opened, owes nothing", () => {
    const threads = [
      threadOf("T1", person("kim"), { resolved: true }),
      threadOf("T2", person("robin"), {}),
      threadOf("T3", person(TEND), {}),
    ]
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS))).toEqual([])
  })

  test("a bot's thread owes only when it was opened in a change request or carries a P1 or P2 badge", () => {
    const fromBot = bot("review-bot")
    const threads = [
      threadOf("T1", fromBot, { openedIn: "CHANGES_REQUESTED" }),
      threadOf("T2", fromBot, { severity: "P1" }),
      threadOf("T3", fromBot, { severity: "P2" }),
      threadOf("T4", fromBot, { severity: "P3" }),
      threadOf("T5", fromBot, {}),
      threadOf("T6", fromBot, { openedIn: "APPROVED" }),
    ]
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS))).toEqual(["thread:T1", "thread:T2", "thread:T3"])
  })

  test("a thread whose last word is its author's or Tend's owes nothing until someone else speaks", () => {
    const threads = [
      threadOf("T1", bot("review-bot"), { severity: "P1", lastBy: person("Robin") }),
      threadOf("T2", person("kim"), { lastBy: person(TEND) }),
      threadOf("T3", person("kim"), { lastBy: person("lee") }),
    ]
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS))).toEqual(["thread:T3"])
  })
})
