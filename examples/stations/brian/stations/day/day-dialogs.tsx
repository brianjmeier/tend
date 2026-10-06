import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react"

import { IconButton, Press, Refusal, useScreen } from "tend/kit"

import type { DrawnBlock, DrawnGoal } from "./presentation"
import type { DrawnName } from "./presentation"
import type { Span } from "./cutting"
import { planningClockOf } from "./time"

type Dispatch = (action: string, input: object) => Promise<object>

export function useDaySubmission(subject: string, onClose: () => void) {
	const scope = useRef({ subject, revision: 0 })
	if (scope.current.subject !== subject) scope.current = { subject, revision: scope.current.revision + 1 }
	const pending = useRef(new Set<string>())
	const last = useRef<{ subject: string; revision: number } | null>(null)
	const [status, setStatus] = useState<{ subject: string; revision: number; busy: boolean; failure: string } | null>(null)
	const mounted = useRef(false)
	useEffect(() => { mounted.current = true; return () => { mounted.current = false; scope.current.revision += 1 } }, [])
	const edit = () => { scope.current.revision += 1 }
	const close = () => { edit(); last.current = null; setStatus(null); onClose() }
	const run = async (work: () => Promise<object>) => {
		const intent = { ...scope.current }
		const key = JSON.stringify([intent.subject, intent.revision])
		if (pending.current.has(key)) return
		pending.current.add(key)
		last.current = intent
		setStatus({ ...intent, busy: true, failure: "" })
		try {
			await work()
			if (mounted.current && scope.current.subject === intent.subject && scope.current.revision === intent.revision) close()
		} catch (error) {
			if (mounted.current && scope.current.subject === intent.subject && last.current === intent) setStatus({ ...intent, busy: false, failure: error instanceof Error ? error.message : String(error) })
		} finally {
			pending.current.delete(key)
			if (mounted.current && scope.current.subject === intent.subject && last.current === intent) setStatus((current) => current === null ? null : { ...current, busy: false })
		}
	}
	const shown = status?.subject === subject ? status : null
	const failure = shown?.failure ?? ""
	return { edit, close, run, busy: shown?.busy === true, failure: failure !== "" && shown?.revision !== scope.current.revision ? `Previous submission failed: ${failure}` : failure }
}

export function DayDialog({ open, title, busy = false, onClose, children }: {
	readonly open: boolean
	readonly title: string
	readonly busy?: boolean
	readonly onClose: () => void
	readonly children: ReactNode
}) {
	const dialog = useRef<HTMLDialogElement>(null)
	const titleId = useId()
	const phone = useScreen().kind === "phone"
	useEffect(() => {
		const element = dialog.current
		if (element === null) return
		if (open && !element.open) element.showModal()
		if (!open && element.open) element.close()
		return () => { if (element.open) element.close() }
	}, [open])
	return <dialog ref={dialog} aria-labelledby={titleId}
		className="m-auto max-h-[min(88dvh,860px)] w-[min(92vw,560px)] max-w-[92vw] overflow-y-auto rounded-palette border border-line bg-surface p-0 text-ink shadow-pop [&::backdrop]:bg-scrim"
		onCancel={(event) => { event.preventDefault(); onClose() }}>
		<header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
			<h2 id={titleId} className="min-w-0 flex-1 text-pane-title font-semibold">{title}</h2>
			<IconButton name="x" label="Close" size={15} box={phone ? 44 : 28} onClick={onClose} />
		</header>
		<div className="flex flex-col gap-3 p-4">
			{busy ? <p role="status" className="text-note text-muted">A submitted change is still in progress. Closing does not cancel it.</p> : null}
			{children}
		</div>
	</dialog>
}

/** Goal changes are bounded, explicit edits; abandoning the dialog never dispatches. */
export function GoalDialog({ open, goal, repositories, dispatch, onClose }: {
	readonly open: boolean
	readonly goal: DrawnGoal | null
	readonly repositories: readonly string[]
	readonly dispatch: Dispatch
	readonly onClose: () => void
}) {
	const [line, setLine] = useState("")
	const [repository, setRepository] = useState("")
	const submission = useDaySubmission(open ? `goal:${goal?.id ?? "new"}` : "closed", onClose)
	const phone = useScreen().kind === "phone"
	const [failure, setFailure] = useState("")
	const form = useRef<HTMLFormElement>(null)
	useEffect(() => {
		if (!open) return
		setLine(goal?.line ?? "")
		setRepository(goal?.repository ?? "")
		setFailure("")
	}, [open, goal?.id])
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		const text = line.trim()
		if (text === "") { setFailure("Name the Goal before saving."); return }
		setFailure("")
		await submission.run(() => goal === null
			? dispatch("createGoal", { line: text, ...(repository === "" ? {} : { repository }) })
			: dispatch("reviseGoal", { id: goal.id, line: text }))
	}
	return <DayDialog open={open} title={goal === null ? "Add a Goal" : `Edit ${goal.line}`} busy={submission.busy} onClose={submission.close}>
		<form ref={form} className="flex flex-col gap-3" onSubmit={(event) => { void submit(event) }}>
			<label className="flex flex-col gap-1 text-note font-medium text-muted">
				{goal === null ? "New Goal" : "Goal"}
				<input autoFocus aria-label={goal === null ? "New Goal" : "Goal"} className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink outline-none focus-visible:outline-2 focus-visible:outline-accent phone:min-h-11 phone:text-base" value={line} onInput={(event) => { submission.edit(); setFailure(""); setLine(event.currentTarget.value) }} />
			</label>
			{goal === null && repositories.length > 0 ? <label className="flex flex-col gap-1 text-note font-medium text-muted">Repository
				<select aria-label="Goal repository" className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink phone:min-h-11 phone:text-base" value={repository} onChange={(event) => { submission.edit(); setRepository(event.currentTarget.value) }}>
					<option value="">No repository</option>
					{repositories.map((name) => <option key={name} value={name}>{name}</option>)}
				</select>
			</label> : null}
			<Refusal text={failure || submission.failure} />
			<div className="flex justify-end gap-2 border-t border-line pt-3">
				<Press kind="quiet" size={phone ? "touch" : "comfortable"} className={phone ? "min-h-11" : undefined} onClick={submission.close}>Cancel</Press>
				<Press kind="primary" size={phone ? "touch" : "comfortable"} className={phone ? "min-h-11" : undefined} icon="check" busy={submission.busy} disabled={line.trim() === ""} onClick={() => form.current?.requestSubmit()}>{goal === null ? "Add" : "Save"}</Press>
			</div>
		</form>
	</DayDialog>
}

/** Move an existing planned block by its local wall time on the Day clock. */
export function BlockTimeDialog({ block, span, names, occupied, zone, dispatch, onClose }: {
	readonly block: DrawnBlock | null
	readonly span: Span | null
	readonly names: readonly DrawnName[]
	readonly occupied: readonly { readonly id: string; readonly title: string; readonly span: Span; readonly ownerBlockId?: string }[]
	readonly zone: string
	readonly dispatch: Dispatch
	readonly onClose: () => void
}) {
	const [start, setStart] = useState("")
	const [end, setEnd] = useState("")
	const [title, setTitle] = useState("")
	const [picked, setPicked] = useState("")
	const sourceKey = block !== null ? `block:${block.id}:${zone}` : span === null ? "closed" : `span:${span.start}:${span.end}:${zone}`
	const submission = useDaySubmission(sourceKey, onClose)
	const phone = useScreen().kind === "phone"
	const [failure, setFailure] = useState("")
	const form = useRef<HTMLFormElement>(null)
	useEffect(() => {
		const sourceSpan = block?.span ?? span
		if (sourceSpan === null || sourceSpan === undefined) return
		const clock = planningClockOf({ zone })
		setStart(clock.timeOf(sourceSpan.start))
		setEnd(clock.timeOf(sourceSpan.end))
		setTitle(block?.title ?? "")
		setPicked("")
		setFailure("")
	}, [sourceKey])
	const clock = planningClockOf({ zone })
	const sourceSpan = block?.span ?? span
	const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
	const conflicts = (() => {
		if (sourceSpan === null || sourceSpan === undefined || !validTime(start) || !validTime(end) || end <= start) return []
		try {
			const day = clock.dayOf(sourceSpan.start)
			const from = clock.instantAt(day, start)
			const to = clock.instantAt(day, end)
			if (from.kind === "gap" || to.kind === "gap") return []
			return occupied.filter((item) => item.id !== block?.id && !(block !== null && item.ownerBlockId === block.id) && item.span.start < to.at && from.at < item.span.end)
		} catch { return [] }
	})()
	const save = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		if (!validTime(start) || !validTime(end)) { setFailure("Enter valid start and end times."); return }
		if (end <= start) { setFailure("End time must be later than start time."); return }
		const name = title.trim()
		const selected = names.find((candidate) => `${candidate.kind}:${candidate.id}` === picked)
		if (block === null && name === "" && selected === undefined) { setFailure("Name the block or choose a published item."); return }
		if (sourceSpan === null || sourceSpan === undefined) return
		setFailure("")
		try {
			const day = clock.dayOf(sourceSpan.start)
			const from = clock.instantAt(day, start)
			const to = clock.instantAt(day, end)
			if (from.kind === "gap") { setFailure(from.reason); return }
			if (to.kind === "gap") { setFailure(to.reason); return }
			await submission.run(() => block !== null
				? dispatch("arrange", { id: block.id, start: from.at, end: to.at })
				: dispatch("cut", { start: from.at, end: to.at, name: name || selected!.title, ...(selected === undefined ? {} : { item: { kind: selected.kind, id: selected.id } }) }))
		} catch (error) {
			setFailure(error instanceof Error ? error.message : String(error))
		}
	}
	const open = block !== null || span !== null
	return <DayDialog open={open} title={block === null ? "Plan time" : "Change planned time"} busy={submission.busy} onClose={submission.close}>
		{!open ? null :
		<form ref={form} className="flex flex-col gap-3" onSubmit={(event) => { void save(event) }}>
			{block === null ? <>
				<label className="flex flex-col gap-1 text-note font-medium text-muted">Name the block<input autoFocus value={title} onInput={(event) => { submission.edit(); setFailure(""); setTitle(event.currentTarget.value) }} className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink phone:min-h-11 phone:text-base" /></label>
				{names.length === 0 ? null : <label className="flex flex-col gap-1 text-note font-medium text-muted">Choose published work <select aria-label="Choose published work" value={picked} onChange={(event) => { submission.edit(); setFailure(""); setPicked(event.currentTarget.value) }} className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink phone:min-h-11 phone:text-base">
					<option value="">Use the title above</option>
					{names.map((entry) => <option key={`${entry.kind}:${entry.id}`} value={`${entry.kind}:${entry.id}`}>{entry.lead} · {entry.title}</option>)}
				</select></label>}
			</> : <p className="text-ui text-muted">{block.title}</p>}
			<div className="grid grid-cols-2 gap-3">
				<label className="flex flex-col gap-1 text-note font-medium text-muted">Starts<input type="time" step={60} value={start} onInput={(event) => { submission.edit(); setFailure(""); setStart(event.currentTarget.value) }} className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink phone:min-h-11 phone:text-base" /></label>
				<label className="flex flex-col gap-1 text-note font-medium text-muted">Ends<input type="time" step={60} value={end} onInput={(event) => { submission.edit(); setFailure(""); setEnd(event.currentTarget.value) }} className="min-h-10 rounded-press border border-line-strong bg-card px-3 text-ui text-ink phone:min-h-11 phone:text-base" /></label>
			</div>
			{conflicts.length === 0 ? null : <div role="status" className="rounded-card border border-amber px-3 py-2 text-note text-warning-text">This overlaps {conflicts.map((item) => item.title).join(", ")}.</div>}
			<Refusal text={failure || submission.failure} />
			<div className="flex justify-end gap-2 border-t border-line pt-3">
				<Press kind="quiet" size={phone ? "touch" : "comfortable"} className={phone ? "min-h-11" : undefined} onClick={submission.close}>Cancel</Press>
				<Press kind="primary" size={phone ? "touch" : "comfortable"} className={phone ? "min-h-11" : undefined} icon="check" busy={submission.busy} onClick={() => form.current?.requestSubmit()}>{block === null ? "Add block" : "Save time"}</Press>
			</div>
		</form>}
	</DayDialog>
}
