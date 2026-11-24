import { describe, expect, test } from "bun:test"

import { bot, handFacts, HEAD, OLD_HEAD, person, reviewed, TEND, threadOf } from "../github/fixtures"
import type { PrFacts } from "../github/facts"
import { lapsedOf, owes, readAsNothing, READ_WITHIN_MS, unread, type Owed } from "./owes"
import type { FindingVerdict, Judged } from "./record"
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
    expect(owes(handFacts({}), DEFAULT_RULINGS, [], []).kind).toBe("nothing")
  })

  test("a merged or closed pull request owes nothing, whatever waits on it, and says which it is", () => {
    const waiting: Partial<PrFacts> = { ...unapproved, ...feedback, mergeable: "CONFLICTING", ci: "red" }
    expect([owes(handFacts({ ...waiting, state: "merged" }), DEFAULT_RULINGS, [], []), owes(handFacts({ ...waiting, state: "closed" }), DEFAULT_RULINGS, [], []), owes(handFacts(waiting), DEFAULT_RULINGS, [], []).kind]).toEqual([
      { kind: "nothing", why: "it is merged", followUps: [] },
      { kind: "nothing", why: "it is closed", followUps: [] },
      "owed",
    ])
  })

  test("a conflict owes a rebase onto its base, red CI a fix, and a change request at the head a fix to its reviewer", () => {
    const owed = owes(handFacts({ ...unapproved, mergeable: "CONFLICTING", ci: "red", reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS, [], [])
    if (owed.kind !== "owed") throw new Error("nothing was owed")
    expect(owed.debts.map((debt) => [debt.owes, debt.to])).toEqual([["rebase", "main"], ["fix", "CI"], ["fix", "@kim"]])
  })

  test("without an approval, review comments, comments since the head and open threads are owed", () => {
    expect(ids(owes(handFacts({ ...feedback }), DEFAULT_RULINGS, [], []))).toEqual(["comment-review:R2", "comment:C1", "thread:T1"])
  })

  test("while someone other than its author approves it, review comments, comments and threads owe nothing and go to follow-ups (adce76ccc, UPK-214)", () => {
    const owed = owes(handFacts({ ...feedback, reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD), ...(feedback.reviews ?? [])] }), DEFAULT_RULINGS, [], [])
    expect(owed.kind).toBe("nothing")
    expect(followUps(owed)).toEqual(["comment-review:R2", "comment:C1", "thread:T1"])
  })

  test("while approved, change requests, red CI and conflicts still owe", () => {
    const owed = owes(handFacts({ mergeable: "CONFLICTING", ci: "red", reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS, [], [])
    expect(ids(owed)).toEqual([`conflict:${"c".repeat(40)}`, `ci:${HEAD}`, "change:R2"])
  })

  test("an approved pull request with CI running, one bot comment and one open thread owes nothing (adce76ccc, UPK-214)", () => {
    const owed = owes(handFacts({ ci: "running", comments: [{ id: "C1", by: bot("review-bot"), body: "walkthrough", at: SINCE_HEAD }], threads: [threadOf("T1", person("kim"), {})] }), DEFAULT_RULINGS, [], [])
    expect(owed.kind).toBe("nothing")
  })

  test("an approval by its author, by a bot or by Tend's own login moves nothing to follow-ups", () => {
    const approvals = [person("Robin"), bot("merge-bot"), person(TEND), person(`${TEND.toUpperCase()}[bot]`)]
    expect(approvals.map((by) => ids(owes(handFacts({ ...feedback, reviews: [reviewed("R1", by, "APPROVED", HEAD), ...(feedback.reviews ?? [])] }), DEFAULT_RULINGS, [], [])).length)).toEqual([3, 3, 3, 3])
  })

  test("a draft GitHub reports CONFLICTING owes only its conflict (d83e05c85, UPK-204)", () => {
    const owed = owes(handFacts({ ...feedback, draft: true, mergeable: "CONFLICTING", ci: "red", reviews: [...(feedback.reviews ?? []), reviewed("R3", person("lee"), "CHANGES_REQUESTED", HEAD)] }), DEFAULT_RULINGS, [], [])
    if (owed.kind !== "owed") throw new Error("nothing was owed")
    expect(owed.debts.map((debt) => debt.owes)).toEqual(["rebase"])
    expect(owed.followUps).toEqual([])
  })

  test("a draft that does not conflict owes nothing", () => {
    expect(owes(handFacts({ ...feedback, draft: true, ci: "red" }), DEFAULT_RULINGS, [], []).kind).toBe("nothing")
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
      [],
      [],
    )
    expect(ids(owed)).toEqual(["change:R2", "comment-review:R3", "thread:T1"])
  })

  test("a bot's commented review without a blocking badge owes nothing", () => {
    expect(ids(owes(handFacts({ reviews: [{ ...reviewed("R2", bot("review-bot"), "COMMENTED", HEAD), body: "Nitpicks: 3" }] }), DEFAULT_RULINGS, [], []))).toEqual([])
  })

  test("a change request at an older head owes no fix: its reviewer owes a look at the new head", () => {
    expect(ids(owes(handFacts({ reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", OLD_HEAD)] }), DEFAULT_RULINGS, [], []))).toEqual([])
  })

  test("a comment made before the head, by the author or by Tend owes nothing, and a comment whose time is unknown is not counted", () => {
    const comments = [
      { id: "C1", by: person("kim"), body: "old", at: BEFORE_HEAD },
      { id: "C2", by: person("robin"), body: "mine", at: SINCE_HEAD },
      { id: "C3", by: person(TEND), body: "progress", at: SINCE_HEAD },
      { id: "C4", by: person("kim"), body: "when?", at: null },
    ]
    expect(ids(owes(handFacts({ ...unapproved, comments }), DEFAULT_RULINGS, [], []))).toEqual([])
  })

  test("a commented review answered by a later verdict at the head owes nothing", () => {
    const reviews = [{ ...reviewed("R2", person("kim"), "COMMENTED", HEAD), body: "hmm" }, reviewed("R3", person("Kim"), "APPROVED", HEAD)]
    expect(owes(handFacts({ reviews }), { ...DEFAULT_RULINGS, followUpsOnceApproved: false }, [], []).kind).toBe("nothing")
  })

  test("a resolved thread, or one its author or Tend opened, owes nothing", () => {
    const threads = [
      threadOf("T1", person("kim"), { resolved: true }),
      threadOf("T2", person("robin"), {}),
      threadOf("T3", person(TEND), {}),
    ]
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS, [], []))).toEqual([])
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
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS, [], []))).toEqual(["thread:T1", "thread:T2", "thread:T3"])
  })

  test("a thread whose last word is its author's or Tend's owes nothing until someone else speaks", () => {
    const threads = [
      threadOf("T1", bot("review-bot"), { severity: "P1", lastBy: person("Robin") }),
      threadOf("T2", person("kim"), { lastBy: person(TEND) }),
      threadOf("T3", person("kim"), { lastBy: person("lee") }),
    ]
    expect(ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS, [], []))).toEqual(["thread:T3"])
  })
})

const READING = { ...DEFAULT_RULINGS, readFirst: true }

const judged = (finding: string, verdict: FindingVerdict, at: string): Judged => ({ finding, head: at, verdict, why: "it asks for the docs to say how", by: "tendy:t-reader", at: 1 })

const unreadIds = (facts: PrFacts, verdicts: readonly Judged[]): readonly string[] => unread(facts, READING, verdicts, []).map((finding) => finding.id)

const owing = (owed: Owed): readonly (readonly [string, string])[] => (owed.kind === "owed" ? owed.debts.map((debt) => [debt.owes, debt.id] as const) : [])

describe("what a pull request owes when its findings are read first", () => {
  test("pr.readFirst is off unless the person turns it on, and off, a verdict kept changes nothing", () => {
    const aside = [judged("comment-review:R2", "nothing", HEAD), judged("comment:C1", "nothing", HEAD), judged("thread:T1", "nothing", HEAD)]
    expect(DEFAULT_RULINGS.readFirst).toBe(false)
    expect([ids(owes(handFacts(feedback), DEFAULT_RULINGS, aside, [])), unread(handFacts(feedback), DEFAULT_RULINGS, aside, [])]).toEqual([["comment-review:R2", "comment:C1", "thread:T1"], []])
  })

  test("on, review comments, comments and threads owe nothing and come back unread, each with who wrote it and why", () => {
    const facts = handFacts(feedback)
    expect(owes(facts, READING, [], []).kind).toBe("nothing")
    expect(unread(facts, READING, [], [])).toEqual([
      { id: "comment-review:R2", to: "@kim", why: "@kim left review comments at the head" },
      { id: "comment:C1", to: "@kim", why: "@kim commented since the head was pushed" },
      { id: "thread:T1", to: "@kim", why: "@kim's thread is unresolved" },
    ])
  })

  test("needs-change makes a finding a fix, needs-answer an answer, each quoting the reading's words on a line of their own, and nothing moves it aside", () => {
    const verdicts = [judged("comment-review:R2", "needs-answer", HEAD), judged("comment:C1", "needs-change", HEAD), judged("thread:T1", "nothing", HEAD)]
    const owed = owes(handFacts(feedback), READING, verdicts, [])
    expect([owing(owed), unreadIds(handFacts(feedback), verdicts)]).toEqual([[["answer", "comment-review:R2"], ["fix", "comment:C1"]], []])
    expect(owed.kind === "owed" ? owed.debts[1]?.why : "").toBe("@kim commented since the head was pushed; read as needing a change:\n> it asks for the docs to say how")
  })

  test("a verdict counts only at the head it was judged at: after a push its finding is unread again", () => {
    const verdicts = [judged("thread:T1", "needs-change", OLD_HEAD), judged("comment:C1", "nothing", OLD_HEAD)]
    const facts = handFacts({ ...feedback, reviews: [] })
    expect([owing(owes(facts, READING, verdicts, [])), unreadIds(facts, verdicts)]).toEqual([[], ["comment:C1", "thread:T1"]])
  })

  test("reading first holds back no conflict, red CI or change request", () => {
    const facts = handFacts({ ...feedback, mergeable: "CONFLICTING", ci: "red", reviews: [reviewed("R3", person("lee"), "CHANGES_REQUESTED", HEAD), ...(feedback.reviews ?? [])] })
    expect([ids(owes(facts, READING, [], [])), unreadIds(facts, [])]).toEqual([[`conflict:${"c".repeat(40)}`, `ci:${HEAD}`, "change:R3"], ["comment-review:R2", "comment:C1", "thread:T1"]])
  })

  test("while approved, its findings are follow-ups as before and none is unread; a draft has none unread", () => {
    const approved = handFacts({ ...feedback, reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD), ...(feedback.reviews ?? [])] })
    expect([followUps(owes(approved, READING, [], [])), unreadIds(approved, []), unreadIds(handFacts({ ...feedback, draft: true }), [])]).toEqual([["comment-review:R2", "comment:C1", "thread:T1"], [], []])
  })

  test("a finding unread past its time is owed unread, said on its line, and waits no more; one still in time waits", () => {
    const facts = handFacts(feedback)
    const owed = owes(facts, READING, [], ["comment:C1"])
    expect([owing(owed), unread(facts, READING, [], ["comment:C1"]).map((one) => one.id)]).toEqual([[["answer", "comment:C1"]], ["comment-review:R2", "thread:T1"]])
    expect(owed.kind === "owed" ? owed.debts[0]?.why : "").toBe("@kim commented since the head was pushed; not read in time")
  })

  test("a verdict kept on a lapsed finding still counts: read as nothing, it is owed nothing", () => {
    const facts = handFacts(feedback)
    expect(owing(owes(facts, READING, [judged("comment:C1", "nothing", HEAD)], ["comment:C1"]))).toEqual([])
  })

  test("a finding lapses ten minutes after it first waited at the head: not a moment before, and only at the head it waited at", () => {
    const waits = [
      { finding: "comment:C1", head: HEAD, owedAt: 1_000 + READ_WITHIN_MS },
      { finding: "thread:T1", head: HEAD, owedAt: 5_000 + READ_WITHIN_MS },
      { finding: "comment-review:R2", head: OLD_HEAD, owedAt: 0 },
    ]
    expect([READ_WITHIN_MS, lapsedOf(waits, HEAD, 1_000 + READ_WITHIN_MS - 1), lapsedOf(waits, HEAD, 1_000 + READ_WITHIN_MS), lapsedOf(waits, HEAD, 5_000 + READ_WITHIN_MS)]).toEqual([
      600_000,
      [],
      ["comment:C1"],
      ["comment:C1", "thread:T1"],
    ])
  })

  test("what was read as needing nothing at the head is listed with the reading's sentence quoted, and nothing older", () => {
    const verdicts = [judged("thread:T1", "nothing", HEAD), judged("comment:C1", "nothing", OLD_HEAD), judged("comment-review:R2", "needs-change", HEAD)]
    expect(readAsNothing(handFacts(feedback), READING, verdicts, [])).toEqual([{ id: "thread:T1", to: "@kim", why: "@kim's thread is unresolved; read as needing nothing:\n> it asks for the docs to say how" }])
    expect(readAsNothing(handFacts(feedback), DEFAULT_RULINGS, verdicts, [])).toEqual([])
  })

  test("a merged or closed pull request has nothing unread", () => {
    expect([unreadIds(handFacts({ ...feedback, state: "merged" }), []), unreadIds(handFacts({ ...feedback, state: "closed" }), [])]).toEqual([[], []])
  })
})

describe("a stacked pull request whose base moved", () => {
  const stacked: Partial<PrFacts> = { baseRef: "robin/base", draft: true, behindBase: 2 }

  test("owes a rebase onto its base, named for the base's head, once that head is ahead of it", () => {
    const owed = owes(handFacts(stacked), DEFAULT_RULINGS, [], [])
    if (owed.kind !== "owed") throw new Error("nothing was owed")
    expect(owed.debts).toEqual([{ owes: "rebase", to: "robin/base", id: `behind:${"c".repeat(40)}`, why: "its base robin/base moved 2 commits ahead of it" }])
  })

  test("owes nothing while its base has not moved or how far is unknown, and a pull request on the default branch owes no rebase for being behind", () => {
    expect([owes(handFacts({ ...stacked, behindBase: 0 }), DEFAULT_RULINGS, [], []).kind, owes(handFacts({ ...stacked, behindBase: null }), DEFAULT_RULINGS, [], []).kind, owes(handFacts({ behindBase: 4 }), DEFAULT_RULINGS, [], []).kind]).toEqual(["nothing", "nothing", "nothing"])
  })

  test("a stacked pull request that conflicts owes the one rebase for its conflict", () => {
    expect(ids(owes(handFacts({ ...stacked, mergeable: "CONFLICTING" }), DEFAULT_RULINGS, [], []))).toEqual([`conflict:${"c".repeat(40)}`])
  })

  test("a base whose default branch is unknown is not counted as stacked", () => {
    expect(owes(handFacts({ ...stacked, defaultBranch: null }), DEFAULT_RULINGS, [], []).kind).toBe("nothing")
  })
})
