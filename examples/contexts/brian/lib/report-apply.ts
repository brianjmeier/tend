/** The one explicit request Day opens when Brian presses Apply on an edited report. */
export const APPLY_REPORT = "apply-report"

export type ReportChange =
	| { id: string; ticketId: string; kind: "status"; value: string }
	| { id: string; ticketId: string; kind: "close" }
	| { id: string; ticketId: string; kind: "estimate"; value: string | number }
	| { id: string; ticketId: string; kind: "comment"; value: string }

export type ApplyReportInput = {
	reportId: string
	revision: string
	applyId: string
	source: { name: string; publishedAt: number }
	changes: ReportChange[]
}

export type ApplyReportOutcome = {
	changeId: string
	ticketId: string
	kind: ReportChange["kind"]
	status: "applied" | "already-applied" | "refused"
	detail: string
}

export type ApplyReportResult = { applyId: string; outcomes: ApplyReportOutcome[] }

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown, maximum: number): value is string => typeof value === "string" && value.length > 0 && value.length <= maximum

const changeOf = (value: unknown): ReportChange | null => {
  if (!record(value) || !text(value.id, 200) || !text(value.ticketId, 200)) return null
  const base = { id: value.id, ticketId: value.ticketId }
  if (value.kind === "close") return { ...base, kind: "close" }
  if (value.kind === "status" && text(value.value, 100)) return { ...base, kind: "status", value: value.value }
  if (value.kind === "comment" && text(value.value, 16_000)) return { ...base, kind: "comment", value: value.value }
  if (value.kind === "estimate" && (text(value.value, 100) || typeof value.value === "number" && Number.isFinite(value.value))) return { ...base, kind: "estimate", value: value.value }
  return null
}

export const decodeApplyReportInput = (value: unknown): ApplyReportInput | null => {
  if (!record(value) || !text(value.reportId, 600) || !text(value.revision, 80) || !text(value.applyId, 100) ||
      !record(value.source) || !text(value.source.name, 200) ||
      !Number.isSafeInteger(value.source.publishedAt) || (value.source.publishedAt as number) < 0 ||
      !Array.isArray(value.changes) || value.changes.length === 0 || value.changes.length > 100) return null
  const changes = value.changes.map(changeOf)
  if (changes.some((change) => change === null)) return null
  const checked = changes as ReportChange[]
  if (new Set(checked.map((change) => change.id)).size !== checked.length) return null
  return { reportId: value.reportId, revision: value.revision, applyId: value.applyId,
    source: { name: value.source.name, publishedAt: value.source.publishedAt as number }, changes: checked }
}

export const decodeApplyReportResult = (value: unknown, input: ApplyReportInput): ApplyReportResult | null => {
  if (!record(value) || value.applyId !== input.applyId || !Array.isArray(value.outcomes) || value.outcomes.length !== input.changes.length) return null
  const expected = new Map(input.changes.map((change) => [change.id, change]))
  const outcomes: ApplyReportOutcome[] = []
  for (const row of value.outcomes) {
    if (!record(row) || !text(row.changeId, 200) || !text(row.ticketId, 200) || !text(row.detail, 2_000) ||
        !["applied", "already-applied", "refused"].includes(String(row.status))) return null
    const change = expected.get(row.changeId)
    if (change === undefined || row.ticketId !== change.ticketId || row.kind !== change.kind) return null
    outcomes.push({ changeId: row.changeId, ticketId: row.ticketId, kind: change.kind, status: row.status as ApplyReportOutcome["status"], detail: row.detail })
    expected.delete(row.changeId)
  }
  return expected.size === 0 ? { applyId: input.applyId, outcomes } : null
}
