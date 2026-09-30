import { createHash } from "node:crypto"

import type { ApplyReportInput, ApplyReportOutcome } from "./lib/report-apply"
import type { ReportDraft } from "./report"

export type DayReportApply = {
	applyId: string
	reportId: string
	revision: number
	input: ApplyReportInput
	state: "pending" | "finished"
	outcomes: ApplyReportOutcome[]
	refusal?: string
}
export type DayReportApplyBook = { applies: DayReportApply[] }
export const EMPTY_REPORT_APPLY_BOOK: DayReportApplyBook = { applies: [] }

export const applyIdOf = (reportId: string, revision: number): string => `day-report-${createHash("sha256").update(`${reportId}\0${revision}`).digest("hex").slice(0, 40)}`

export const applyInputOf = (draft: ReportDraft, applyId: string): ApplyReportInput => ({
	reportId: draft.id,
	revision: String(draft.revision),
	applyId,
	source: { name: draft.sources.backlog.source, publishedAt: draft.sources.backlog.publishedAt },
	changes: draft.changes.map((change) => {
		const base = { id: change.id, ticketId: change.itemId }
		if (change.kind === "close") return { ...base, kind: "close" as const }
		if (change.kind === "comment") return { ...base, kind: "comment" as const, value: change.body }
		return { ...base, kind: change.kind, value: change.value }
	}),
})

export const queueReportApply = (book: DayReportApplyBook, draft: ReportDraft): { book: DayReportApplyBook; apply: DayReportApply } => {
	const applyId = applyIdOf(draft.id, draft.revision)
	const prior = book.applies.find((entry) => entry.applyId === applyId)
	if (prior !== undefined) return { book, apply: prior }
	const apply: DayReportApply = { applyId, reportId: draft.id, revision: draft.revision, input: applyInputOf(draft, applyId), state: "pending", outcomes: [] }
	return { book: { ...book, applies: [...book.applies, apply] }, apply }
}

export const finishReportApply = (book: DayReportApplyBook, applyId: string, answer: { outcomes?: ApplyReportOutcome[]; refusal?: string }): DayReportApplyBook => {
	const current = book.applies.find((entry) => entry.applyId === applyId)
	if (current === undefined || current.state === "finished") return book
	return { ...book, applies: book.applies.map((entry) => entry.applyId === applyId ? {
		...entry, state: "finished", outcomes: answer.outcomes ?? [], ...(answer.refusal === undefined ? {} : { refusal: answer.refusal }),
	} : entry) }
}

export const pendingReportApplies = (book: DayReportApplyBook): DayReportApply[] => book.applies.filter((entry) => entry.state === "pending")
