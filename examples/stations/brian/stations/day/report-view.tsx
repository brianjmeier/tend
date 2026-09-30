import { Press, useScreen } from "tend/kit"

import type { ProposedBacklogChange, ReportDraft } from "./report"
import type { DayReportApply } from "./report-apply"

export type ReportEdit = Pick<ReportDraft, "recap" | "changes">

export type ReportDraftViewProps = {
	readonly draft: ReportDraft
	readonly onEdit: (edit: ReportEdit) => void
	readonly editingDisabled?: boolean
	readonly onApply?: () => void | Promise<void>
	readonly applying?: boolean
	readonly applyState?: DayReportApply
	readonly unsavedEdits?: boolean
}

const INPUT = "min-h-10 w-full rounded-press border border-line-strong bg-card px-3 py-2 text-row-title text-ink outline-none placeholder:text-faint focus-visible:outline-2 focus-visible:outline-accent"
const TEXTAREA = "min-h-24 w-full resize-y rounded-card border border-line-strong bg-card px-3 py-2 text-prose leading-[1.5] text-ink outline-none placeholder:text-faint focus-visible:outline-2 focus-visible:outline-accent"
const LABEL = "flex min-w-0 flex-1 flex-col gap-1 text-note font-medium text-muted"

const writtenAt = (at: number | null): string => at === null ? "not recorded" : `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`

const ageAtReport = (at: number, reportAt: number): string => {
	const minutes = Math.floor(Math.max(0, reportAt - at) / 60_000)
	if (minutes === 0) return "at report time"
	if (minutes < 60) return `${minutes}m before report`
	const hours = Math.floor(minutes / 60)
	if (hours < 24) return `${hours}h before report`
	const days = Math.floor(hours / 24)
	return `${days}d before report`
}

function SourceFreshness({ draft }: { readonly draft: ReportDraft }) {
	const worker = draft.sources.workerFeed
	const workerState = worker.status === "fresh" ? "Fresh" : worker.status === "stale" ? "Stale" : "Unavailable"
	const workerTone = worker.status === "stale" ? "text-warning-text" : worker.status === "fresh" ? "text-green" : "text-muted"
	const backlogAt = draft.sources.backlog.publishedAt
	const backlogWhen = backlogAt === 0 ? "not published" : `published ${writtenAt(backlogAt)} · ${ageAtReport(backlogAt, draft.updatedAt)}`
	return (
		<section aria-label="Report sources" data-report-sources="" className="grid gap-2 border-y border-line py-3 text-note sm:grid-cols-2">
			<p className="min-w-0"><span className="font-semibold text-ink">Workers · </span><span className={workerTone}>{workerState}</span><span className="text-muted"> · {writtenAt(worker.at)}</span></p>
			<p className="min-w-0"><span className="font-semibold text-ink">Backlog · </span><span className="text-ink">{draft.sources.backlog.source || "Source unavailable"}</span><span className="text-muted"> · {backlogWhen}</span></p>
		</section>
	)
}

function ChangeEditor({ change, onChange, onRemove, disabled }: {
	readonly change: ProposedBacklogChange
	readonly onChange: (change: ProposedBacklogChange) => void
	readonly onRemove: () => void
	readonly disabled: boolean
}) {
	const target = change.kind === "status" ? "status" : change.kind === "estimate" ? "estimate" : change.kind === "close" ? "close" : "comment"
	return (
		<fieldset data-report-change={change.id} className="min-w-0 rounded-card border border-line bg-card p-3">
			<legend className="px-1 text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">Proposed {target}</legend>
			<div className="flex flex-col gap-3">
				<label className={LABEL}>Ticket id<input aria-label={`Ticket id for ${change.id}`} className={INPUT} disabled={disabled} value={change.itemId} onInput={(event) => onChange({ ...change, itemId: event.currentTarget.value })} /></label>
				{change.kind === "status" || change.kind === "estimate" ? (
					<label className={LABEL}>{change.kind === "status" ? "Proposed status" : "Proposed estimate"}<input aria-label={`${change.kind} for ${change.id}`} className={INPUT} disabled={disabled} value={change.value} onInput={(event) => onChange({ ...change, value: event.currentTarget.value })} /></label>
				) : null}
				{change.kind === "comment" ? (
					<label className={LABEL}>Comment<textarea aria-label={`Comment for ${change.id}`} className={TEXTAREA} disabled={disabled} value={change.body} onInput={(event) => onChange({ ...change, body: event.currentTarget.value })} /></label>
				) : null}
				<label className={LABEL}>Why<textarea aria-label={`Reason for ${change.id}`} className={TEXTAREA} disabled={disabled} value={change.reason} onInput={(event) => onChange({ ...change, reason: event.currentTarget.value })} /></label>
				<div className="flex justify-end"><Press kind="danger" size="sm" disabled={disabled} onClick={onRemove}>Remove change</Press></div>
			</div>
		</fieldset>
	)
}

/** Night's record (slice 8), listed by Day above the sweep's recap: what waits first, then what ran. */
function LastNight({ lines }: { readonly lines: readonly string[] }) {
	if (lines.length === 0) return null
	return (
		<section aria-labelledby="report-last-night-title" data-report-last-night="" className="flex flex-col gap-1">
			<h3 id="report-last-night-title" className="text-row-title font-semibold">Last night</h3>
			<ul className="flex flex-col gap-1 text-note text-ink">
				{lines.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
			</ul>
		</section>
	)
}

export function ReportDraftView({ draft, onEdit, editingDisabled = false, onApply, applying = false, applyState, unsavedEdits = false }: ReportDraftViewProps) {
	const phone = useScreen().kind === "phone"
	const editRecap = (recap: string) => onEdit({ recap, changes: draft.changes })
	const editChange = (updated: ProposedBacklogChange) => onEdit({
		recap: draft.recap,
		changes: draft.changes.map((change) => change.id === updated.id ? updated : change),
	})
	const removeChange = (id: string) => onEdit({
		recap: draft.recap,
		changes: draft.changes.filter((change) => change.id !== id),
	})
	const unavailable = onApply === undefined
	const noChanges = draft.changes.length === 0
	const finished = applyState?.state === "finished"
	const pending = applying || applyState?.state === "pending"
	const applyReason = unavailable ? "Applying proposed changes to Backlog is not available yet."
		: unsavedEdits ? "Save this report revision before applying it to Backlog."
		: noChanges ? "This report has no proposed ticket changes."
		: pending ? "Waiting for Backlog to report each change."
		: finished ? "This revision was sent to Backlog. Edit and save it to apply another revision."
		: undefined
	const outcomeLabel = (status: string) => status === "applied" ? "Applied" : status === "already-applied" ? "Already applied" : "Refused"
	return (
		<article data-report-draft={draft.id} className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-4 text-ink sm:px-5">
			<header className="flex flex-wrap items-baseline justify-between gap-2">
				<div>
					<p className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">Report · {draft.day}</p>
					<h2 className="text-row-title font-semibold">The day so far</h2>
				</div>
				<span className="font-mono text-fact text-muted">Revision {draft.revision}</span>
			</header>
			<SourceFreshness draft={draft} />
			<LastNight lines={draft.lastNight ?? []} />
			<label className={LABEL}>Recap<textarea aria-label="Report recap" className={TEXTAREA} disabled={editingDisabled} value={draft.recap} onInput={(event) => editRecap(event.currentTarget.value)} /></label>
			<section aria-labelledby="report-changes-title" className="flex flex-col gap-3">
				<div className="flex items-baseline justify-between gap-2">
					<h3 id="report-changes-title" className="text-row-title font-semibold">Proposed changes</h3>
					<span className="font-mono text-fact text-muted">{draft.changes.length}</span>
				</div>
				{draft.changes.length === 0 ? <p className="rounded-card border border-line px-3 py-3 text-note text-muted">No proposed ticket changes.</p> : null}
				{draft.changes.map((change) => <ChangeEditor key={change.id} change={change} onChange={editChange} onRemove={() => removeChange(change.id)} disabled={editingDisabled} />)}
			</section>
			<footer className={phone ? "flex flex-col gap-2 border-t border-line pt-3" : "flex items-center justify-between gap-3 border-t border-line pt-3"}>
				{applyReason === undefined ? <span className="text-note text-muted">Nothing is written to Backlog until you press Apply.</span> : <p role="status" className="text-note text-muted">{applyReason}</p>}
				<Press kind="primary" size={phone ? "touch" : "md"} disabled={unavailable || pending || editingDisabled || unsavedEdits || noChanges || finished} title={applyReason} busy={pending} onClick={onApply}>Apply</Press>
			</footer>
			{applyState?.state === "finished" ? <section aria-label="Backlog apply results" role="status" className="grid gap-2 border-t border-line pt-3 text-note">
				{applyState.refusal === undefined ? null : <p>{applyState.refusal}</p>}
				{applyState.outcomes.map((outcome) => <p key={outcome.changeId} data-apply-outcome={outcome.changeId}><strong>{outcomeLabel(outcome.status)} · {outcome.ticketId}</strong><span className="text-muted"> · {outcome.detail}</span></p>)}
				{applyState.outcomes.length === 0 && applyState.refusal === undefined ? <p>Backlog returned no per-change result.</p> : null}
			</section> : null}
		</article>
	)
}
