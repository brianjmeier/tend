import { expect, test } from "bun:test"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { DayWorkerFeed } from "./lib/day-worker-feed"
import type { Items } from "./lib/published-items"
import {
  claimReport, decodeReportBook, editReportDraft, EMPTY_REPORT_BOOK, encodeReportBook,
  finishReport, reportInputsOf, resumeReport, withSweepSession,
} from "./report"
import { readReportBook, saveReportBook } from "./report-store"
import { finishReportApply, pendingReportApplies, queueReportApply } from "./report-apply"
import { planningClockOf } from "./time"

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const at = (day: string, time: string) => clock.timerAt(day, time)
const items: Items = { source: "Tracker · ONE", publishedAt: at("2026-09-21", "07:55"), items: [
  { kind: "ticket", id: "ticket-one", key: "ONE-1", title: "Build Day", isDone: false, url: "", repository: "tend" },
] }
const workers: DayWorkerFeed = { status: "fresh", at: at("2026-09-21", "07:55"), workers: [] }
const inputs = reportInputsOf(workers, items)
const content = (recap = "Day moved forward. One ticket needs review.") => ({
  recap, inputs, changes: [{ id: "change-one", kind: "status" as const, itemId: "ticket-one", value: "in review", reason: "The Worker returned a reviewable result." }],
})

test("morning waits for 08:00 on a tick, but an early opening runs once for the planning day", () => {
  const before = at("2026-09-21", "07:45")
  expect(claimReport(EMPTY_REPORT_BOOK, clock, before, { kind: "morning", opening: false })).toMatchObject({ kind: "wait", until: at("2026-09-21", "08:00") })
  const early = claimReport(EMPTY_REPORT_BOOK, clock, before, { kind: "morning", opening: true })
  expect(early).toMatchObject({ kind: "start", run: { key: "morning:2026-09-21", day: "2026-09-21", trigger: "morning" } })
  expect(claimReport(early.book, clock, before + 1_000, { kind: "morning", opening: false }).kind).toBe("resume")
  expect(claimReport(early.book, clock, at("2026-09-21", "08:00"), { kind: "morning", opening: false })).toMatchObject({ kind: "resume", run: { key: "morning:2026-09-21" } })
  const finished = finishReport(early.book, early.run!.key, at("2026-09-21", "08:01"), content())
  expect(claimReport(finished.book, clock, at("2026-09-21", "08:02"), { kind: "morning", opening: false }).kind).toBe("done")
})

test("08:00 uses the selected IANA zone across a daylight-saving change", () => {
  const madrid = planningClockOf({ zone: "Europe/Madrid" })
  const day = "2026-03-29"
  const due = madrid.timerAt(day, "08:00")
  expect(claimReport(EMPTY_REPORT_BOOK, madrid, due - 1, { kind: "morning", opening: false })).toMatchObject({ kind: "wait", until: due })
  expect(claimReport(EMPTY_REPORT_BOOK, madrid, due, { kind: "morning", opening: false })).toMatchObject({ kind: "start", run: { day } })
})

test("the morning report revises last night's draft while keeping a separate run record", () => {
  const evening = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-20", "16:00"), { kind: "wrap-up" })
  const first = finishReport(evening.book, evening.run!.key, at("2026-09-20", "16:05"), content("Evening recap."))
  const morning = claimReport(first.book, clock, at("2026-09-21", "08:00"), { kind: "morning", opening: false })
  expect(morning.run).toMatchObject({ key: "morning:2026-09-21", draftId: "wrap-up:2026-09-20" })
  const revised = finishReport(morning.book, morning.run!.key, at("2026-09-21", "08:03"), content("Morning recap with the night's changes."))
  expect(revised.book.runs.map((run) => [run.key, run.status])).toEqual([["wrap-up:2026-09-20", "finished"], ["morning:2026-09-21", "finished"]])
  expect(revised.book.drafts).toMatchObject([{ id: "wrap-up:2026-09-20", revision: 2, recap: "Morning recap with the night's changes.", latestRunKey: "morning:2026-09-21" }])
  expect(finishReport(revised.book, morning.run!.key, at("2026-09-21", "08:04"), content()).book).toBe(revised.book)
})

test("a named standup claims once in its ten-minute lead and unrelated meetings do not", () => {
  const start = at("2026-09-21", "09:30")
  const signal = { kind: "standup" as const, occurrence: { id: "meeting-one", title: "Stand Up 2/4 Week 1", start } }
  expect(claimReport(EMPTY_REPORT_BOOK, clock, start - 11 * 60_000, signal)).toMatchObject({ kind: "wait", until: start - 10 * 60_000 })
  const claimed = claimReport(EMPTY_REPORT_BOOK, clock, start - 10 * 60_000, signal)
  expect(claimed).toMatchObject({ kind: "start", run: { key: "standup:2026-09-21:meeting-one" } })
  expect(claimReport(claimed.book, clock, start - 5 * 60_000, signal).kind).toBe("resume")
  expect(claimReport(EMPTY_REPORT_BOOK, clock, start, signal).kind).toBe("wait")
  expect(claimReport(EMPTY_REPORT_BOOK, clock, start - 5 * 60_000, { ...signal, occurrence: { ...signal.occurrence, title: "Product sync" } }).kind).toBe("wait")
})

test("on-demand runs are keyed by a press id, and a claimed sweep session survives a restart", () => {
  const first = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "10:00"), { kind: "on-demand", requestId: "press-one" })
  const attached = withSweepSession(first.book, first.run!.key, "sweep-one")
  const restored = decodeReportBook(encodeReportBook(attached))
  expect(claimReport(restored, clock, at("2026-09-21", "10:01"), { kind: "on-demand", requestId: "press-one" })).toMatchObject({ kind: "resume", run: { sweepSessionId: "sweep-one" } })
  expect(claimReport(restored, clock, at("2026-09-21", "10:01"), { kind: "on-demand", requestId: "press-two" })).toMatchObject({ kind: "start", run: { key: "on-demand:2026-09-21:press-two" } })
  expect(() => withSweepSession(restored, first.run!.key, "another-sweep")).toThrow("already owns sweep-one")
  expect(resumeReport(restored, first.run!.key).kind).toBe("resume")
})

test("stale Workers are recorded as unknown inputs, and ticket changes are explicit proposals", () => {
  const stale = reportInputsOf({ ...workers, status: "stale" }, items)
  expect(stale.workers).toEqual([])
  expect(stale.workerFeed).toEqual({ status: "stale", at: workers.at })
  const claimed = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "11:00"), { kind: "on-demand", requestId: "press-one" })
  const finished = finishReport(claimed.book, claimed.run!.key, at("2026-09-21", "11:02"), { ...content(), inputs: stale })
  expect(finished.draft).toMatchObject({ recap: "Day moved forward. One ticket needs review.", sources: { workerFeed: { status: "stale" }, backlog: { source: "Tracker · ONE" } }, changes: [{ kind: "status", itemId: "ticket-one" }] })
  expect(() => finishReport(claimed.book, claimed.run!.key, at("2026-09-21", "11:02"), { ...content(), changes: [{ id: "bad", kind: "close", itemId: "unpublished", reason: "Guess" }] })).toThrow("not in Backlog's published items")
  const projectItems: Items = { ...items, items: [{ kind: "project", id: "project-one", key: "", title: "Day", isDone: false, url: "", repository: "tend", tickets: [{ id: "ticket-one", key: "ONE-1", title: "Build Day", isDone: false }] }] }
  expect(() => finishReport(claimed.book, claimed.run!.key, at("2026-09-21", "11:02"), { ...content(), inputs: reportInputsOf(workers, projectItems), changes: [{ id: "bad", kind: "close", itemId: "project-one", reason: "A project is not a ticket" }] })).toThrow("not in Backlog's published items")
  const edited = editReportDraft(finished.book, finished.draft.id, finished.draft.revision, at("2026-09-21", "11:05"), { ...content("Edited recap."), changes: [] })
  expect(edited.drafts[0]).toMatchObject({ revision: 2, recap: "Edited recap.", changes: [] })
})

test("a saved report cannot overwrite a newer morning revision from an old open view", () => {
  const evening = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-20", "16:00"), { kind: "wrap-up" })
  const first = finishReport(evening.book, evening.run!.key, at("2026-09-20", "16:05"), content("Evening recap."))
  const morning = claimReport(first.book, clock, at("2026-09-21", "08:00"), { kind: "morning", opening: false })
  const revised = finishReport(morning.book, morning.run!.key, at("2026-09-21", "08:03"), content("Morning recap with new proposals."))
  expect(() => editReportDraft(revised.book, first.draft.id, first.draft.revision, at("2026-09-21", "08:04"), { ...content("My older edits."), changes: [] }))
    .toThrow("changed since you opened it")
  expect(revised.book.drafts[0]).toMatchObject({ revision: 2, recap: "Morning recap with new proposals.", changes: [{ id: "change-one" }] })
})

test("the report book is a private durable file with claims and drafts intact after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-reports-"))
  try {
    expect(await readReportBook(root)).toEqual(EMPTY_REPORT_BOOK)
    const claim = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "16:00"), { kind: "wrap-up" })
    const finished = finishReport(claim.book, claim.run!.key, at("2026-09-21", "16:02"), content())
    await saveReportBook(root, finished.book)
    expect(await readReportBook(root)).toEqual(finished.book)
    expect((await stat(join(root, "reports.json"))).mode & 0o077).toBe(0)
    expect(claimReport(await readReportBook(root), clock, at("2026-09-21", "16:03"), { kind: "wrap-up" }).kind).toBe("done")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a report apply freezes the saved revision, retries with one request id, and records partial outcomes", () => {
	const claimed = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "16:00"), { kind: "wrap-up" })
	const saved = finishReport(claimed.book, claimed.run!.key, at("2026-09-21", "16:02"), content()).draft
	const queued = queueReportApply({ applies: [] }, saved)
	expect(queued.apply.input).toMatchObject({ reportId: saved.id, revision: String(saved.revision), changes: [{ id: "change-one", ticketId: "ticket-one", kind: "status", value: "in review" }] })
	expect(pendingReportApplies(queued.book)).toEqual([queued.apply])
	expect(queueReportApply(queued.book, saved)).toEqual({ book: queued.book, apply: queued.apply })
	const partial = finishReportApply(queued.book, queued.apply.applyId, { outcomes: [
		{ changeId: "change-one", ticketId: "ticket-one", kind: "status", status: "applied", detail: "Status set through Backlog." },
		{ changeId: "change-two", ticketId: "ticket-two", kind: "estimate", status: "refused", detail: "Estimates are unsupported." },
	] })
	expect(pendingReportApplies(partial)).toEqual([])
	expect(partial.applies[0]?.outcomes.map((outcome) => outcome.status)).toEqual(["applied", "refused"])
	expect(finishReportApply(partial, queued.apply.applyId, { refusal: "late duplicate" })).toBe(partial)
})

test("a completed run without its draft is refused as an incomplete durable record", () => {
  const claimed = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "16:00"), { kind: "wrap-up" })
  const finished = { ...claimed.run!, status: "finished" as const, finishedAt: at("2026-09-21", "16:02") }
  expect(() => decodeReportBook(encodeReportBook({ runs: [finished], drafts: [] }))).toThrow("without its draft")
})

test("a malformed or oversized report file cannot become an unreadable saved draft", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-reports-invalid-"))
  try {
    await writeFile(join(root, "reports.json"), "{}", { mode: 0o600 })
    await expect(readReportBook(root)).rejects.toThrow("malformed")
    const claim = claimReport(EMPTY_REPORT_BOOK, clock, at("2026-09-21", "16:00"), { kind: "wrap-up" })
    const finished = finishReport(claim.book, claim.run!.key, at("2026-09-21", "16:02"), content())
    const large = { ...finished.book, drafts: [{ ...finished.draft, recap: "x".repeat(17 * 1_048_576) }] }
    await expect(saveReportBook(root, large)).rejects.toThrow("exceeds 16 MiB")
  } finally { await rm(root, { recursive: true, force: true }) }
})
