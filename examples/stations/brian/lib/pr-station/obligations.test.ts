import { expect, test } from "bun:test"

import { PREPARED_HEAD, tendOf, type Tend } from "./testing/tend"
import { headOf, ME } from "./testing/world"

const n = 3680
const head = headOf(n)
const nextHead = "e".repeat(40)
const base = "c".repeat(40)
const newBase = "d".repeat(40)
const now = Date.parse("2026-09-11T12:00:00Z")
const thread = (lastId: string) => [{ by: "reviewer-alpha", id: "thread-1", lastId }]
const idsOf = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.explain(n).lanes.fix

const firstWorld = () => ({ switches: { fixing: "on" as const }, prs: [{
  number: n, author: ME, remembered: { selfReviewedAtHead: true }, head, baseHead: base, hasConflicts: true, ci: "failing" as const,
  reviewBot: "reviewedHead" as const, changeRequestsAtHead: [{ id: "review-1", by: "reviewer-alpha" }],
  threads: thread("comment-1"),
}] })

const fixerFromBeforeTheSplit = (tend: Tend) => tend.wear("sess-1", [])

test("one completed fix credits each native ID once; a new same-head event and moving base are fresh work", async () => {
  const tend = await tendOf(firstWorld())
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const initial = idsOf(tend)
  expect(initial.assigned.map((entry) => entry.id)).toEqual([`conflict:${base}`, `ci:${head}`, "change:review-1", "thread:thread-1:comment-1"])
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(idsOf(tend).satisfied.map((entry) => entry.id)).toEqual(initial.assigned.map((entry) => entry.id))
  expect(tend.explain(n).history.total).toBe(5)
  tend.github(n, { baseHead: newBase, changeRequestsAtHead: [{ id: "review-1", by: "reviewer-alpha" }, { id: "review-2", by: "reviewer-alpha" }], threads: thread("comment-2") })
  await tend.tick()
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual([`conflict:${newBase}`, "change:review-2", "thread:thread-1:comment-2"])
  expect(idsOf(tend).satisfied.map((entry) => entry.id)).toContain(`ci:${head}`)
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.explain(n).history.total).toBe(8)
  await tend.tick()
  expect(tend.explain(n).history.total).toBe(8)
})

test("a standalone PR comment on my current head is treated as possible review feedback", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{
    number: n, author: ME, reviewBot: "reviewedHead", comments: [{ id: "comment-reviewish", at: now - 5 * 60_000, by: "reviewer-alpha", words: "This looks like it still needs the guard." }],
  }] })
  await tend.tick()
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual(["comment:comment-reviewish"])
  expect(idsOf(tend).assigned[0]!.reason).toBe("standalone PR comment may be a review")
})

test("a standalone PR comment older than my current head is not new fix work", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{
    number: n, author: ME, reviewBot: "reviewedHead", comments: [{ id: "old-comment", at: now - 2 * 60 * 60_000, by: "reviewer-alpha", words: "Earlier concern." }],
  }] })
  await tend.tick()
  expect(idsOf(tend).assigned).toEqual([])
})

const commented = (over: { id: string; by: string; isBot?: boolean; body?: string; head?: string }) => ({ head, body: "", state: "COMMENTED" as const, ...over })

test("a review that only comments at my head, from a person other than me, is owed a fix like requested changes and says so on the row", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true }, recordedReviews: [commented({ id: "review-c1", by: "reviewer-alpha", body: "Have you considered the empty case?" })] }] })
  await tend.tick()
  expect(idsOf(tend).outstanding.map((entry) => [entry.id, entry.reason])).toEqual([["comment-review:review-c1", "review comments to address"]])
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Fix", headline: "review comments by @reviewer-alpha", next: "Review · review comments by @reviewer-alpha" })
  expect(tend.seen()[0]!.gates?.review).toBe("bad")
})

test("a bot's commented review is owed only when it carries a P1 or P2 badge", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", recordedReviews: [
    commented({ id: "bot-p1", by: "chatgpt-codex-connector", isBot: true, body: "![P1 Badge](https://img.shields.io/badge/P1-orange) Guard the empty list" }),
    commented({ id: "bot-p2", by: "coderabbitai", isBot: true, body: "**P2-medium** the retry never backs off" }),
    commented({ id: "bot-p3", by: "coderabbitai", isBot: true, body: "![P3 Badge](https://img.shields.io/badge/P3-yellow) a nit" }),
    commented({ id: "bot-plain", by: "coderabbitai", isBot: true, body: "Actionable comments posted: 0" }),
  ] }] })
  await tend.tick()
  expect(idsOf(tend).outstanding.map((entry) => entry.id)).toEqual(["comment-review:bot-p1", "comment-review:bot-p2"])
})

test("my own commented review, and one at an older head, owe nothing", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", recordedReviews: [
    commented({ id: "mine", by: ME, body: "Note to self." }),
    commented({ id: "older", by: "reviewer-alpha", head: nextHead, body: "Earlier thought." }),
  ] }] })
  await tend.tick()
  expect(idsOf(tend).outstanding).toEqual([])
  expect(tend.seen()[0]!.gates?.review).not.toBe("bad")
})

test("a reply in a review thread, after the reviewer approved, owes nothing and keeps the review gate green", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", isApproved: true, recordedReviews: [
    { id: "approve", head, state: "APPROVED", by: "reviewer-alpha", body: "LGTM" },
    commented({ id: "reply", by: "reviewer-alpha" }),
  ] }] })
  await tend.tick()
  expect(idsOf(tend).outstanding).toEqual([])
  expect(tend.seen()[0]!.gates?.review).not.toBe("bad")
})

test("a commented review the same reviewer follows with an approval at my head owes nothing", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", isApproved: true, recordedReviews: [
    commented({ id: "question", by: "reviewer-alpha", body: "Why the extra branch?" }),
    { id: "approve", head, state: "APPROVED", by: "reviewer-alpha", body: "Makes sense now." },
  ] }] })
  await tend.tick()
  expect(idsOf(tend).outstanding).toEqual([])
  expect(tend.seen()[0]!.gates?.review).not.toBe("bad")
})

test("a later commented review by the same reviewer does not hide their earlier change request", async () => {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const change = { id: "alice-change", author: { login: "alice" }, state: "CHANGES_REQUESTED" as const, body: "Please split this.", commit: { oid: head }, submittedAt: at(10) }
  const comment = { id: "alice-comment", author: { login: "alice" }, state: "COMMENTED" as const, body: "One more thing.", commit: { oid: head }, submittedAt: at(5) }
  const tend = await tendOf({ prs: [{ number: n, author: ME, reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } }] }, { reviewConnections: new Map([[n, { latestReviews: [comment], reviews: [change, comment] }]]) })
  await tend.tick()
  expect(idsOf(tend).outstanding.map((entry) => entry.id)).toEqual(["change:alice-change", "comment-review:alice-comment"])
  expect(tend.seen()[0]).toMatchObject({ headline: "changes requested by @alice", then: expect.arrayContaining(["Review · review comments by @alice"]) })
})

test("a question after Push stays with the held assignment until the worker can finish", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const assignment = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  tend.drawAsk("sess-1")
  await tend.reports.question("sess-1", { pr: n, question: "Which migration should go first?" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Answer" })
  expect(idsOf(tend).satisfied[0]!.assignmentIds).toEqual([assignment])
  await tend.press.answer(n, "The smaller migration")
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  tend.github(n, { head: nextHead, ci: "running" })
  await tend.tick()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ scope: nextHead, id: `ci:${head}`, assignmentId: assignment }))
})

test("a failed Push keeps its known assignment held with the failure reason until another Push succeeds", async () => {
  const tend = await tendOf({ prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const assignment = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  await tend.reports.fix("sess-1", { pr: n, verdict: "blocked", summary: "the push failed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Push", headline: "Fix ready · held: the push failed" })
  expect(idsOf(tend).satisfied[0]!.assignmentIds).toEqual([assignment])
  expect(idsOf(tend).assigned).toEqual([])
  expect(tend.explain(n).history.total).toBe(2)
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  tend.github(n, { head: nextHead, ci: "running" })
  await tend.tick()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ scope: nextHead, id: `ci:${head}`, assignmentId: assignment }))
})

test("ADR Push approval for held A never authorizes active B's pushed report", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, isAdr: true, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const original = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { threads: thread("comment-B") })
  await tend.tick()
  const newer = idsOf(tend).assigned.find((entry) => entry.id === "thread:thread-1:comment-B")!.assignmentIds[0]!
  await tend.press.push(n)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  tend.github(n, { head: nextHead, ci: "running" })
  await tend.tick()
  expect(tend.explain(n).history.recent.filter((receipt) => receipt.assignmentId === newer)).toEqual([])
  expect((await tend.remembered(n)).kept).toBeNull()
})

test("new work wakes a held fixer without crediting the later debt before its own report", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const original = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(idsOf(tend).satisfied.map((entry) => entry.id)).toEqual([`ci:${head}`])
  tend.github(n, { threads: thread("comment-2") })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "spoken")).toHaveLength(1)
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual(["thread:thread-1:comment-2"])
  expect(idsOf(tend).satisfied[0]!.assignmentIds).toEqual([original])
  expect(tend.explain(n).history.total).toBe(2)
})

test("Push continues the held assignment and credits only its original IDs at the pushed head", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const assignment = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  tend.github(n, { head: nextHead, ci: "running", threads: thread("comment-new") })
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ scope: nextHead, id: `ci:${head}`, assignmentId: assignment }))
  expect(tend.explain(n).lanes.fix.outstanding.map((entry) => entry.id)).toEqual(["thread:thread-1:comment-new"])
  await tend.tick()
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual(["thread:thread-1:comment-new"])
})

test("held A continued by Push while newer B is open on the same session: the moved-head pushed report is B's initial report, B is credited and A is not", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const original = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { threads: thread("comment-B") })
  await tend.tick()
  const newer = idsOf(tend).assigned.find((entry) => entry.id === "thread:thread-1:comment-B")!.assignmentIds[0]!
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  tend.github(n, { head: nextHead, ci: "running" })
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  await tend.tick()
  const atNextHead = tend.explain(n).history.recent.filter((receipt) => receipt.scope === nextHead)
  expect(atNextHead.map((receipt) => receipt.assignmentId)).toEqual([newer])
  expect(atNextHead.map((receipt) => receipt.id)).toEqual(["thread:thread-1:comment-B"])
  expect(tend.explain(n).history.recent.filter((receipt) => receipt.assignmentId === original).map((receipt) => receipt.scope)).toEqual([head])
})

test("ADR approval for A survives B's nothing report and credits only A's Push", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, isAdr: true, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.press.fix(n)
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const original = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { threads: thread("comment-B") })
  await tend.tick()
  const newer = idsOf(tend).assigned.find((entry) => entry.id === "thread:thread-1:comment-B")!.assignmentIds[0]!
  await tend.press.push(n)
  await tend.reboot()
  await tend.tick()
  expect(tend.explain(n).history.recent).toContainEqual(expect.objectContaining({ scope: PREPARED_HEAD, id: `ci:${head}`, assignmentId: original }))
  expect(tend.explain(n).history.recent.filter((receipt) => receipt.scope === PREPARED_HEAD && receipt.assignmentId === newer)).toEqual([])
})

test("ready A survives newer B's nothing report and restart; Push credits only A at its reported head", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  const original = idsOf(tend).assigned[0]!.assignmentIds[0]!
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { threads: thread("comment-B") })
  await tend.tick()
  const newer = idsOf(tend).assigned.find((entry) => entry.id === "thread:thread-1:comment-B")!.assignmentIds[0]!
  expect(newer).not.toBe(original)
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Push" })
  await tend.reboot()
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Push" })
  tend.gitRefusesPushOnce("the prepared commit is not in the fixer's clone")
  await tend.press.push(n)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: nextHead })
  tend.worker("sess-1", "resting")
  tend.github(n, { head: nextHead, ci: "running" })
  await tend.tick()
  const receipts = tend.explain(n).history.recent
  expect(receipts).toContainEqual(expect.objectContaining({ scope: nextHead, id: `ci:${head}`, assignmentId: original }))
  expect(receipts).toContainEqual(expect.objectContaining({ scope: head, id: "thread:thread-1:comment-B", assignmentId: newer }))
  expect(receipts.filter((receipt) => receipt.scope === nextHead && receipt.assignmentId === original).map((receipt) => receipt.id)).toEqual([`ci:${head}`])
})

test("a ready report filed again, and a reviewed report filed again, acknowledge once without repeating a hold or GitHub review", async () => {
  const author = await tendOf({ prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await author.press.fix(n)
  await author.tick()
  fixerFromBeforeTheSplit(author)
  const fixAssignment = idsOf(author).assigned[0]!.assignmentIds[0]!
  await author.reports.fix("sess-1", { pr: n, verdict: "ready" })
  author.worker("sess-1", "resting")
  await author.tick()
  const held = author.ledger.length
  await author.reports.fix("sess-1", { pr: n, verdict: "ready" })
  await author.tick()
  expect(author.ledger).toHaveLength(held)
  expect(idsOf(author).satisfied[0]!.assignmentIds).toEqual([fixAssignment])
  expect(author.explain(n).history.total).toBe(2)

  const reviewer = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await reviewer.tick()
  await reviewer.reports.review("sess-1", { pr: n })
  reviewer.worker("sess-1", "resting")
  await reviewer.tick()
  await reviewer.reports.review("sess-1", { pr: n })
  await reviewer.tick()
  expect(reviewer.happened.filter((event) => event.kind === "posted")).toHaveLength(1)
})

test("a held ready report filed again with different words is a continuation, not a duplicate", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  await tend.reports.fix("sess-1", { pr: n, verdict: "ready", why: "the guard moved into the parser" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect((await tend.remembered(n)).landing?.why).toBe("the guard moved into the parser")
})

test("receipts at an earlier head survive movement, return and cleanup without covering a different head", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, remembered: { selfReviewedAtHead: true }, ci: "failing", reviewBot: "reviewedHead" }] })
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { head: nextHead })
  await tend.tick()
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual([`ci:${nextHead}`])
  expect(tend.explain(n).history.total).toBe(2)
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  tend.github(n, { isMerged: true })
  await tend.tick()
  tend.github(n, { isMerged: false, head })
  await tend.tick()
  expect(idsOf(tend).satisfied.map((entry) => entry.id)).toEqual([`ci:${head}`])
  expect(tend.explain(n).history.total).toBeGreaterThanOrEqual(2)
})

test("an ask arriving during review A remains owed after A posts later at the same head", async () => {
  const askAt = Date.parse("2026-09-11T11:57:00Z")
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  tend.github(n, { rereviewAsks: [{ id: "ask-B", at: askAt }] })
  await tend.tick()
  expect(tend.explain(n).lanes.review.outstanding.map((entry) => entry.id)).toEqual(["ask:ask-B"])
  await tend.reports.review("sess-1", { pr: n, head })
  tend.worker("sess-1", "resting")
  tend.github(n, { requestedReviewers: [], myReviewAt: head, myReviewSubmittedAt: askAt + 60_000 })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "posted")).toHaveLength(1)
  expect(tend.explain(n).lanes.review.outstanding.map((entry) => entry.id)).toEqual(["ask:ask-B"])
  await tend.tick()
  expect(tend.explain(n).lanes.review.assigned.map((entry) => entry.id)).toEqual(["ask:ask-B"])
})

test("a held draft replies once per new native ask, while Post leaves later review work owed", async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: n, requestedReviewers: [ME], ci: "green" }] })
  await tend.tick()
  await tend.reports.review("sess-1", { pr: n, hold: true })
  tend.worker("sess-1", "resting")
  await tend.tick()
  const held = tend.happened.filter((event) => event.kind === "commented").length
  const askAt = tend.now() + 60_000
  tend.github(n, { reviewRequestEvents: [{ id: "request-B", at: askAt }] })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "commented")).toHaveLength(held + 1)
  expect(tend.explain(n).lanes["held-reply"].satisfied.map((entry) => entry.id)).toEqual(["reply:request-B"])
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "commented")).toHaveLength(held + 1)
  tend.github(n, { rereviewAsks: [{ id: "comment-C", at: askAt + 60_000 }] })
  await tend.refresh()
  await tend.press.post(n)
  expect(tend.happened.filter((event) => event.kind === "posted")).toHaveLength(1)
  await tend.tick()
  expect(tend.explain(n).lanes.review.assigned.map((entry) => entry.id)).toContain("ask:comment-C")
})

test("the review bot's issue comment after my head, even its failure reply to a nudge, is still read by a fix round", async () => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{
    number: n, author: ME, reviewBot: "reviewedOlderHead", remembered: { selfReviewedAtHead: true },
    comments: [{ id: "bot-failed", at: now - 5 * 60_000, by: "coderabbitai", isBot: true, words: `@${ME} I couldn't produce a complete response to this request. Please try again.` }],
  }] })
  await tend.tick()
  expect(idsOf(tend).assigned.map((entry) => entry.id)).toEqual(["comment:bot-failed"])
})

const commentRound = () => tendOf({ switches: { fixing: "on" }, prs: [{
  number: n, author: ME, reviewBot: "reviewedOlderHead", remembered: { selfReviewedAtHead: true },
  comments: [{ id: "bot-failed", at: now - 5 * 60_000, by: "coderabbitai", isBot: true, words: "I couldn't produce a complete response to this request. Please try again." }],
}] })

test("a fix round that reports nothing and leaves the head alone is credited as before", async () => {
  const tend = await commentRound()
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  expect(idsOf(tend).satisfied.map((entry) => entry.id)).toEqual(["comment:bot-failed"])
  expect(tend.seen()[0]!.refusal).toBeNull()
})

test("a fix round that reports nothing but moved the head is flagged on the desk and told so", async () => {
  const tend = await commentRound()
  await tend.tick()
  fixerFromBeforeTheSplit(tend)
  tend.github(n, { head: nextHead })
  await tend.reports.fix("sess-1", { pr: n, verdict: "already-fixed" })
  tend.worker("sess-1", "resting")
  await tend.tick()
  const flag = `The fix round reported nothing but moved the head from ${head.slice(0, 7)} to ${nextHead.slice(0, 7)}.`
  expect(tend.seen()[0]!.refusal).toContain(flag)
  expect(tend.happened.filter((event) => event.kind === "spoken" && event.session === "sess-1").map((event) => event.kind === "spoken" ? event.words : "")).toEqual([expect.stringContaining(flag)])
})
