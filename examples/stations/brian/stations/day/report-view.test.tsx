import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render"

import { setScreenWidth } from "../../testing/test-dom"
import type { ReportDraft, ProposedBacklogChange } from "./report"
import type { DayReportApply } from "./report-apply"
import { ReportDraftView } from "./report-view"

afterEach(() => {
	cleanup()
	setScreenWidth(1440)
})

const day = "2026-09-21"
const createdAt = Date.parse("2026-09-21T12:00:00.000Z")
const changes: ProposedBacklogChange[] = [
	{ id: "status-one", kind: "status", itemId: "ticket-one", value: "in review", reason: "The work is ready for review." },
	{ id: "estimate-one", kind: "estimate", itemId: "ticket-two", value: "3", reason: "Two steps remain." },
	{ id: "close-one", kind: "close", itemId: "ticket-three", reason: "The ticket is complete." },
	{ id: "comment-one", kind: "comment", itemId: "ticket-four", body: "The migration is ready.", reason: "The Worker verified the result." },
]
const draft: ReportDraft = {
	id: "report-one", day, revision: 2, createdAt, updatedAt: createdAt,
	latestRunKey: "wrap-up:2026-09-21", sweepSessionId: "sweep-one",
	recap: "Day moved forward. One ticket needs review.",
	sources: {
		workerFeed: { status: "stale", at: createdAt - 25 * 60_000 },
		backlog: { source: "Tracker · ONE", publishedAt: createdAt - 6 * 60_000 },
	},
	changes,
}

test("the report recap, source ages and every ticket change are readable and editable", () => {
	const edits: Array<{ recap: string; changes: ProposedBacklogChange[] }> = []
	const { getByRole, getByLabelText, getByText, container, rerender } = render(<ReportDraftView draft={draft} onEdit={(edit) => edits.push(edit)} />)
	expect(container.querySelector("[data-report-draft]")?.textContent).toContain("Report · 2026-09-21")
	expect(getByRole("region", { name: "Report sources" }).textContent).toContain("Workers · Stale")
	expect(getByText(/Tracker · ONE/)).toBeTruthy()
	expect(getByText(/6m before report/)).toBeTruthy()

	fireEvent.input(getByLabelText("Report recap"), { target: { value: "Updated recap." } })
	expect(edits.at(-1)?.recap).toBe("Updated recap.")
	fireEvent.input(getByLabelText("status for status-one"), { target: { value: "blocked" } })
	expect(edits.at(-1)?.changes[0]).toMatchObject({ value: "blocked" })
	fireEvent.input(getByLabelText("estimate for estimate-one"), { target: { value: "5" } })
	expect(edits.at(-1)?.changes[1]).toMatchObject({ value: "5" })
	fireEvent.input(getByLabelText("Ticket id for close-one"), { target: { value: "ticket-other" } })
	expect(edits.at(-1)?.changes[2]).toMatchObject({ itemId: "ticket-other" })
	fireEvent.input(getByLabelText("Comment for comment-one"), { target: { value: "A clearer comment." } })
	expect(edits.at(-1)?.changes[3]).toMatchObject({ body: "A clearer comment." })

	const comment = container.querySelector('[data-report-change="comment-one"]') as HTMLElement
	fireEvent.click(within(comment).getByRole("button", { name: "Remove change" }))
	const edited = edits.at(-1)!
	expect(edited.changes.map((change) => change.id)).toEqual(["status-one", "estimate-one", "close-one"])
	rerender(<ReportDraftView draft={{ ...draft, ...edited }} onEdit={(edit) => edits.push(edit)} />)
	expect(container.querySelectorAll("[data-report-change]")).toHaveLength(3)
	expect(getByRole("button", { name: "Apply" })).toBeTruthy()
})

test("Apply explains that it is unavailable until the caller supplies a handler", () => {
	const { getByRole, getByText } = render(<ReportDraftView draft={draft} onEdit={() => {}} />)
	const apply = getByRole("button", { name: "Apply" }) as HTMLButtonElement
	expect(apply.disabled).toBe(true)
	expect(apply.title).toContain("not available yet")
	expect(getByText("Applying proposed changes to Backlog is not available yet.")).toBeTruthy()
})

test("saving holds report fields until the response arrives", () => {
	const { getByLabelText, getAllByRole } = render(<ReportDraftView draft={draft} onEdit={() => {}} editingDisabled />)
	expect((getByLabelText("Report recap") as HTMLTextAreaElement).disabled).toBe(true)
	expect((getByLabelText("status for status-one") as HTMLInputElement).disabled).toBe(true)
	expect((getByLabelText("Comment for comment-one") as HTMLTextAreaElement).disabled).toBe(true)
	expect(getAllByRole("button", { name: "Remove change" }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
})

test("a revised morning report measures source age at the revision, not last evening's creation", () => {
	const morning = Date.parse("2026-09-22T11:00:00.000Z")
	const revised: ReportDraft = { ...draft, updatedAt: morning,
		sources: { ...draft.sources, backlog: { ...draft.sources.backlog, publishedAt: morning - 6 * 60_000 } },
	}
	const { getByText } = render(<ReportDraftView draft={revised} onEdit={() => {}} />)
	expect(getByText(/6m before report/)).toBeTruthy()
})

test("an unpublished Backlog source has no invented 1970 timestamp", () => {
	const unpublished: ReportDraft = { ...draft, sources: { ...draft.sources, backlog: { source: "", publishedAt: 0 } } }
	const { getByRole } = render(<ReportDraftView draft={unpublished} onEdit={() => {}} />)
	expect(getByRole("region", { name: "Report sources" }).textContent).toContain("Backlog · Source unavailable · not published")
})

test("Apply is a direct press once the caller supplies a handler", () => {
	let applied = 0
	const { getByRole, queryByRole } = render(<ReportDraftView draft={draft} onEdit={() => {}} onApply={() => { applied += 1 }} />)
	const apply = getByRole("button", { name: "Apply" }) as HTMLButtonElement
	expect(apply.disabled).toBe(false)
	expect(queryByRole("dialog")).toBeNull()
	fireEvent.click(apply)
	expect(applied).toBe(1)
})

test("a report with no proposed changes has nothing to Apply", () => {
	const { getByRole, getByText } = render(<ReportDraftView draft={{ ...draft, changes: [] }} onEdit={() => {}} onApply={() => {}} />)
	expect((getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
	expect(getByText("This report has no proposed ticket changes.")).toBeTruthy()
})

test("the same report actions fit the phone column without a modal", () => {
	setScreenWidth(390, 844)
	const { getByRole, getByText, queryByRole } = render(<ReportDraftView draft={draft} onEdit={() => {}} />)
	const actions = getByText("Applying proposed changes to Backlog is not available yet.").parentElement
	expect(actions?.className).toContain("flex-col")
	expect((getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
	expect(queryByRole("dialog")).toBeNull()
})

test("a pending Apply is disabled and settled per-change refusals are shown truthfully on phone", () => {
	setScreenWidth(390, 844)
	const pending: DayReportApply = { applyId: "day-report-a", reportId: draft.id, revision: draft.revision, input: { reportId: draft.id, revision: String(draft.revision), applyId: "day-report-a", source: { name: "Tracker · ONE", publishedAt: createdAt }, changes: [] }, state: "pending", outcomes: [] }
	const first = render(<ReportDraftView draft={draft} onEdit={() => {}} onApply={() => {}} applyState={pending} />)
	expect((first.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
	expect(first.getByRole("status").textContent).toContain("Waiting for Backlog")
	first.unmount()
	const finished: DayReportApply = { ...pending, state: "finished", outcomes: [
		{ changeId: "status-one", ticketId: "ticket-one", kind: "status", status: "applied", detail: "Status set to inReview through Backlog." },
		{ changeId: "estimate-one", ticketId: "ticket-two", kind: "estimate", status: "refused", detail: "Backlog's ticket source does not support estimates." },
	] }
	const view = render(<ReportDraftView draft={draft} onEdit={() => {}} onApply={() => {}} applyState={finished} />)
	expect((view.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
	expect(view.container.querySelector('[aria-label="Backlog apply results"]')?.textContent).toContain("Applied · ticket-one")
	expect(view.container.querySelector('[aria-label="Backlog apply results"]')?.textContent).toContain("Refused · ticket-two")
	expect(view.container.querySelector('[aria-label="Backlog apply results"]')?.textContent).toContain("Backlog's ticket source does not support estimates.")
})
