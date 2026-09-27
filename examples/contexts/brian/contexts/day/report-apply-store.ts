import { join } from "node:path"

import { ensurePrivateDirectory, readPrivateJson, writePrivateJson } from "./lib/private-state"
import { EMPTY_REPORT_APPLY_BOOK, type DayReportApply, type DayReportApplyBook } from "./report-apply"
import { dayReportRoot } from "./report-store"
import { decodeApplyReportInput, type ApplyReportOutcome } from "./lib/report-apply"

const FILE = "report-applies.json"
const PRIVATE = "Day's report apply root is not private owned state."
const SHAPE = "Day's report apply journal is malformed."
const MAX_BYTES = 16 * 1_048_576
const bounded = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max
const outcome = (value: unknown): value is ApplyReportOutcome => typeof value === "object" && value !== null &&
	bounded((value as ApplyReportOutcome).changeId, 200) && bounded((value as ApplyReportOutcome).ticketId, 200) &&
	["status", "close", "estimate", "comment"].includes((value as ApplyReportOutcome).kind) &&
	["applied", "already-applied", "refused"].includes((value as ApplyReportOutcome).status) && bounded((value as ApplyReportOutcome).detail, 2_000)

const decode = (value: unknown): DayReportApplyBook => {
	if (typeof value !== "object" || value === null || !Array.isArray((value as DayReportApplyBook).applies) || (value as DayReportApplyBook).applies.length > 10_000) throw new Error(SHAPE)
	const applies = (value as DayReportApplyBook).applies.map((entry: DayReportApply): DayReportApply => {
		if (typeof entry !== "object" || entry === null || !bounded(entry.applyId, 100) || !bounded(entry.reportId, 600) || !Number.isSafeInteger(entry.revision) || entry.revision < 1 || (entry.state !== "pending" && entry.state !== "finished") || !Array.isArray(entry.outcomes) || entry.outcomes.some((item) => !outcome(item))) throw new Error(SHAPE)
		if (decodeApplyReportInput(entry.input) === null || entry.input.applyId !== entry.applyId || entry.input.reportId !== entry.reportId || entry.input.revision !== String(entry.revision) || (entry.refusal !== undefined && (typeof entry.refusal !== "string" || entry.refusal.length > 2_000))) throw new Error(SHAPE)
		return entry
	})
	if (new Set(applies.map((entry) => entry.applyId)).size !== applies.length) throw new Error(SHAPE)
	return { applies }
}

export const dayReportApplyRoot = (environment: Readonly<Record<string, string | undefined>> = process.env, namespace = "day"): string => dayReportRoot(environment, namespace)
export const readReportApplyBook = async (root: string): Promise<DayReportApplyBook> => {
	const directory = await ensurePrivateDirectory(root, PRIVATE)
	const value = await readPrivateJson(join(directory, FILE), { maxBytes: 16 * 1_048_576, stateError: PRIVATE, shapeError: SHAPE })
	return value === undefined ? EMPTY_REPORT_APPLY_BOOK : decode(value)
}
export const saveReportApplyBook = async (root: string, book: DayReportApplyBook): Promise<void> => {
	const directory = await ensurePrivateDirectory(root, PRIVATE)
	const written = JSON.stringify(book)
	if (Buffer.byteLength(written) + 1 > MAX_BYTES) throw new Error("Day's report apply journal exceeds 16 MiB.")
	await writePrivateJson(directory, FILE, book)
}
