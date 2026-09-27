import { isRecord, isString } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"
import type { Item } from "./lib/published-items"
import { APPLY_REPORT, decodeApplyReportInput, type ApplyReportInput, type ApplyReportOutcome, type ApplyReportResult, type ReportChange } from "./lib/report-apply"
import type { Ticket, TicketSource } from "./sources/contract"

export { APPLY_REPORT }
export type { ApplyReportInput, ApplyReportOutcome, ApplyReportResult, ReportChange }

type Receipt = { key: string; state: "pending" | "finished"; outcome?: ApplyReportOutcome }
type ReceiptFile = { receipts: Receipt[] }
const MAX_RECEIPTS = 10_000
const bounded = (value: unknown, maximum: number): value is string => isString(value) && value.length > 0 && value.length <= maximum

const decodeReceipts = (value: unknown): ReceiptFile => {
	if (!isRecord(value) || !Array.isArray(value.receipts) || value.receipts.length > MAX_RECEIPTS) throw new Error("Invalid report apply receipts.")
	const receipts = value.receipts.map((entry): Receipt => {
		if (!isRecord(entry) || !bounded(entry.key, 600) || (entry.state !== "pending" && entry.state !== "finished")) throw new Error("Invalid report apply receipt.")
		if (entry.state === "pending") return { key: entry.key, state: "pending" }
		if (!isRecord(entry.outcome) || !bounded(entry.outcome.changeId, 300) || !bounded(entry.outcome.ticketId, 300) ||
			!["status", "close", "estimate", "comment"].includes(String(entry.outcome.kind)) ||
			!["applied", "already-applied", "refused"].includes(String(entry.outcome.status)) ||
			!bounded(entry.outcome.detail, 2_000)) throw new Error("Invalid report apply outcome receipt.")
		return { key: entry.key, state: "finished", outcome: entry.outcome as unknown as ApplyReportOutcome }
	})
	if (new Set(receipts.map((receipt) => receipt.key)).size !== receipts.length) throw new Error("Invalid report apply receipts.")
	return { receipts }
}

export const decodeApplyReport = decodeApplyReportInput

export type ApplyWorld = {
	path: string
	readTicket: (id: string) => Promise<Ticket>
	comment: TicketSource["comment"]
	update: TicketSource["update"]
}

const empty = (): ReceiptFile => ({ receipts: [] })

const load = async (world: ApplyWorld): Promise<ReceiptFile> => {
	const loaded = await loadDurableFile(world.path, { decode: decodeReceipts, missing: empty })
	if (!loaded.ok) throw new Error("Backlog cannot read its report apply receipts; no ticket changes were attempted.")
	return loaded.value
}

const save = (world: ApplyWorld, file: ReceiptFile) => {
	if (file.receipts.length > MAX_RECEIPTS) throw new Error("Backlog's report apply receipts are full.")
	return saveDurableFile(world.path, file)
}
const receiptKey = (input: ApplyReportInput, change: ReportChange) => `${input.applyId}:${change.id}`
const outcome = (change: ReportChange, status: ApplyReportOutcome["status"], detail: string): ApplyReportOutcome => ({ changeId: change.id, ticketId: change.ticketId, kind: change.kind, status, detail })
const finish = async (world: ApplyWorld, file: ReceiptFile, key: string, result: ApplyReportOutcome) => {
	file.receipts = [...file.receipts.filter((receipt) => receipt.key !== key), { key, state: "finished", outcome: result }]
	await save(world, file)
	return result
}

const statusFor = (change: ReportChange): string | null => change.kind === "close" ? "done" : change.kind === "status" ? change.value : null

const changeOne = async (world: ApplyWorld, input: ApplyReportInput, change: ReportChange, file: ReceiptFile, published: readonly Item[], sourceName: string, publishedAt: number): Promise<ApplyReportOutcome> => {
	const key = receiptKey(input, change)
	const prior = file.receipts.find((receipt) => receipt.key === key)
	if (prior?.state === "finished" && prior.outcome !== undefined) return prior.outcome
	if (input.source.name !== sourceName || input.source.publishedAt > publishedAt) return finish(world, file, key, outcome(change, "refused", "This report does not name Backlog's published source."))
	if (!published.some((item) => item.kind === "ticket" && item.id === change.ticketId)) return finish(world, file, key, outcome(change, "refused", "This ticket is not among Backlog's currently published tickets."))
	let ticket: Ticket
	try { ticket = await world.readTicket(change.ticketId) } catch { return finish(world, file, key, outcome(change, "refused", "Backlog could not read this ticket.")) }
	if (ticket.id !== change.ticketId || ticket.isGone) return finish(world, file, key, outcome(change, "refused", "The source no longer identifies this as an available ticket."))
	if (change.kind === "estimate") return finish(world, file, key, outcome(change, "refused", "Backlog's ticket source does not support estimates."))
	if (change.kind === "comment" && change.value.trim() === "") return finish(world, file, key, outcome(change, "refused", "A comment needs some words."))
	if (change.kind === "status" && !["triage", "backlog", "prioritized", "inProgress", "inReview", "done"].includes(change.value)) return finish(world, file, key, outcome(change, "refused", "Backlog does not recognize this status."))
	const status = statusFor(change)
	if (status !== null && ticket.status === status) return finish(world, file, key, outcome(change, "already-applied", `Ticket already has status ${status}.`))
	if (prior?.state === "pending" && status === null) return outcome(change, "refused", "A previous attempt may have reached the tracker; check the ticket before retrying this comment.")
	file.receipts.push({ key, state: "pending" })
	await save(world, file)
	try {
		if (status !== null) await world.update(ticket.id, { status: status as Ticket["status"] })
		else if (change.kind === "comment") await world.comment(ticket.id, change.value.trim())
		else return finish(world, file, key, outcome(change, "refused", "Backlog does not support this change."))
		return await finish(world, file, key, outcome(change, "applied", status === null ? "Comment posted through Backlog." : `Status set to ${status} through Backlog.`))
	} catch {
		return outcome(change, "refused", "Backlog's write failed. A retry will not repeat this item until its receipt is resolved.")
	}
}

/** Applies only a pressed, edited report, one change at a time, retaining durable receipts before a request is settled. */
export const applyReport = async (world: ApplyWorld, input: ApplyReportInput, published: readonly Item[], sourceName: string, publishedAt: number): Promise<ApplyReportResult> => {
	const file = await load(world)
	const outcomes: ApplyReportOutcome[] = []
	for (const change of input.changes) outcomes.push(await changeOne(world, input, change, file, published, sourceName, publishedAt))
	return { applyId: input.applyId, outcomes }
}

export const invalidApplyReport = (applyId: string): ApplyReportResult => ({ applyId, outcomes: [] })
