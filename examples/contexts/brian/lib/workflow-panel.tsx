/**
 * A Worker's workflow on its desk (workflows design v3 §4): the strip at the
 * head of its conversation — one line per node, dot · word · title ·
 * occupants — and the node panel each line opens, keyed `workflow:<node
 * context id>`: the node's title with `ephemeral · <worker>` beside it, the
 * prompt verbatim, `model · thinking`, the actions the node declares, the
 * sessions that passed through it and their outcomes, and Promote as the
 * lead press. Every fact is read off `WorkerRegion.workflows`, the record
 * the context projects; nothing here writes anything but the one verb.
 *
 * A node has no state of its own past what its stays say: pending until
 * someone enters, working while someone stands in it, done once every stay
 * closed, failed when a stay's outcome says so (the board's rule 3).
 */

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { ageOf, IconButton, Menu, Press, sessionKey, StateDot, useDismiss, useNow, useSessionAffordances, type LifeState, type RegionStage, type SessionAffordances } from "tend/kit"

import { messageOf } from "./errors"
import type { PassedEntry, WorkflowNode, WorkflowRecord } from "./workflow-record"

const PREFIX = "workflow:"

/** The desk key of a node's panel: its context id, which is unique across
 *  every Worker's workflow where the node's own id is not. */
export const workflowKey = (contextId: string): string => `${PREFIX}${contextId}`
export const workflowOfKey = (key: string): string | null => (key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null)

export type NodeWord = "pending" | "working" | "done" | "failed"
export type NodeLife = { readonly word: NodeWord; readonly dot: LifeState }

const isFailure = (entry: PassedEntry): boolean => entry.outcome !== undefined && /^fail/i.test(entry.outcome)

/** The board's rule 3, in the desk's words. */
export const nodeLife = (node: WorkflowNode): NodeLife => {
	if (node.occupants.length > 0) return { word: "working", dot: "working" }
	if (node.passed.some(isFailure)) return { word: "failed", dot: "broken" }
	if (node.passed.length > 0) return { word: "done", dot: "settled" }
	return { word: "pending", dot: "resting" }
}

/** One stay's word: standing, or how it went. */
export const stayLife = (entry: PassedEntry): NodeLife => {
	if (entry.leftAt === undefined) return { word: "working", dot: "working" }
	if (isFailure(entry)) return { word: "failed", dot: "broken" }
	return { word: "done", dot: "settled" }
}

export type NodeOnRecord = { readonly record: WorkflowRecord; readonly node: WorkflowNode }

export const findNode = (workflows: readonly WorkflowRecord[] | undefined, contextId: string): NodeOnRecord | null => {
	for (const record of workflows ?? []) {
		const node = record.nodes.find((candidate) => candidate.contextId === contextId)
		if (node !== undefined) return { record, node }
	}
	return null
}

export const recordOf = (workflows: readonly WorkflowRecord[] | undefined, owner: string): WorkflowRecord | null =>
	(workflows ?? []).find((record) => record.owner === owner) ?? null

/** `model · thinking`, whichever the node names; the Worker's own when neither. */
export const modelLine = (node: Pick<WorkflowNode, "model" | "thinkingLevel">): string => {
	const parts = [node.model, node.thinkingLevel].filter((part): part is string => part !== undefined && part.length > 0)
	return parts.length === 0 ? "the Worker's own model" : parts.join(" · ")
}

/** The stays in reading order: whoever stands in the node first, then the rest newest first. */
export const staysOf = (node: WorkflowNode): readonly PassedEntry[] =>
	[...node.passed].sort((a, b) => {
		const standing = Number(b.leftAt === undefined) - Number(a.leftAt === undefined)
		return standing !== 0 ? standing : Date.parse(b.enteredAt) - Date.parse(a.enteredAt)
	})

type Names = (sessionId: string) => string

/** Take me to a session's place: its own context's desk where the stage
 *  knows the way, this context's desk otherwise. */
const openSession = (stage: RegionStage, sessionId: string) => {
	if (stage.openSession !== undefined) stage.openSession(sessionId, "replace")
	else stage.open(sessionKey(sessionId))
}

/* ————— the strip: the Worker's nodes at the head of its conversation ————— */

export function WorkflowStrip({ record, stage }: { readonly record: WorkflowRecord; readonly stage: RegionStage }) {
	if (record.nodes.length === 0) return null
	return (
		<div role="group" aria-label={`Workflow · ${record.nodes.length}`} data-desk-workflow={record.owner} className="flex flex-none flex-col border-b border-line bg-paper-deep px-3 py-[3px] text-meta">
			{record.nodes.map((node) => {
				const life = nodeLife(node)
				return (
					<button
						key={node.id}
						type="button"
						data-desk-workflow-node={life.word}
						className="flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-chip border-0 bg-transparent px-1 py-0 text-left text-meta hover:bg-hover touch:min-h-9"
						title={`Open the ${node.title} node`}
						onClick={() => stage.open(workflowKey(node.contextId))}
					>
						<StateDot state={life.dot} />
						<span className="flex-none text-muted">{life.word}</span>
						<span className="min-w-0 flex-1 truncate text-ink">{node.title}</span>
						<span className="flex-none font-mono text-fact text-faint">{node.occupants.length === 0 ? "" : `${node.occupants.length} in`}</span>
					</button>
				)
			})}
		</div>
	)
}

/* ————— the panel: one node, on the Worker's desk ————— */

/** The inline field beside Promote: the name the permanent context takes
 *  (the node's id until Brian types another) and the one sentence the ask
 *  carries; ⏎ sends, Esc folds it. */
function PromoteField({
	node,
	onSend,
	onCancel,
	busy,
}: {
	readonly node: WorkflowNode
	readonly onSend: (name: string, summary: string) => void
	readonly onCancel: () => void
	readonly busy: boolean
}) {
	const [name, setName] = useState(node.id)
	const [summary, setSummary] = useState("")
	const ready = name.trim().length > 0 && summary.trim().length > 0 && !busy
	const send = () => {
		if (ready) onSend(name.trim(), summary.trim())
	}
	const keys = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "Enter") {
			event.preventDefault()
			send()
		} else if (event.key === "Escape") {
			event.preventDefault()
			onCancel()
		}
	}
	const field = "h-7 rounded-card border border-line-strong bg-card px-[10px] text-row-title text-ink outline-none placeholder:text-faint"
	return (
		<div data-promote-field="" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
			<input aria-label="Context name" className={`${field} w-[10rem] font-mono text-fact`} value={name} disabled={busy} onInput={(event) => setName((event.target as HTMLInputElement).value)} onKeyDown={keys} />
			<input aria-label="Why it should stay" className={`${field} min-w-[12rem] flex-1 font-sans`} placeholder="One sentence: what it does and why it should stay" value={summary} autoFocus disabled={busy} onInput={(event) => setSummary((event.target as HTMLInputElement).value)} onKeyDown={keys} />
			<Press kind="primary" size="comfortable" icon="arrow_ur" busy={busy} disabled={!ready} onClick={send}>Promote</Press>
			<IconButton name="x" label="Cancel" size={13} box={24} disabled={busy} onClick={onCancel} />
		</div>
	)
}

type OwnerSession = Parameters<NonNullable<SessionAffordances["openBoard"]>>[0]

export function NodePanel({
	found,
	owner,
	workerName,
	names,
	dispatch,
	stage,
}: {
	readonly found: NodeOnRecord
	/** The owning Worker's session while it is on the board: Open board needs the whole of it. */
	readonly owner: OwnerSession | undefined
	/** The owning Worker's name, beside `ephemeral`. */
	readonly workerName: string
	/** A session's name, for the stays. */
	readonly names: Names
	readonly dispatch: (action: string, input: object) => Promise<object>
	readonly stage: RegionStage
}) {
	const { record, node } = found
	const now = useNow()
	const affordances = useSessionAffordances()
	const life = nodeLife(node)
	const [menu, setMenu] = useState(false)
	const menuRoot = useRef<HTMLDivElement>(null)
	useDismiss(menu, (target) => target instanceof Element && menuRoot.current?.contains(target) === true, () => setMenu(false))
	const [promoting, setPromoting] = useState(false)
	const [busy, setBusy] = useState(false)
	const [refusal, setRefusal] = useState<string | null>(null)
	const staged = node.promotion
	const promote = async (name: string, summary: string) => {
		setBusy(true)
		setRefusal(null)
		try {
			await dispatch("promote", { node: node.id, name, summary, session: record.owner })
			setPromoting(false)
		} catch (error) {
			setRefusal(messageOf(error))
		} finally {
			setBusy(false)
		}
	}
	const openBoard = () => {
		if (affordances?.openBoard !== undefined && owner !== undefined) affordances.openBoard(owner, record.board)
		else openSession(stage, record.owner)
	}
	const stays = staysOf(node)
	const outcomes = stays.filter((entry) => entry.outcome !== undefined && entry.outcome.length > 0)
	return (
		<div data-desk={workflowKey(node.contextId)} data-node-state={life.word} className="flex min-h-0 flex-1 flex-col">
			<div ref={menuRoot} className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3 phone:h-auto phone:flex-wrap phone:py-2">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Workers</span>
					<span className="text-faint">›</span>
					<span className="truncate">{workerName}</span>
					<span className="text-faint">›</span>
					<span className="font-mono">{node.id}</span>
				</span>
				<span className="flex-1" />
				<span data-state-word="" className="inline-flex items-center gap-[6px] whitespace-nowrap text-note text-muted">
					<StateDot state={life.dot} />
					{life.word}
				</span>
				<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(workflowKey(node.contextId), "beside")} />
				<IconButton name="dots" label="More" size={16} active={menu} onClick={() => setMenu((held) => !held)} />
				<IconButton name="x" label="Back to the board" size={16} onClick={() => stage.close()} />
				{menu ? (
					<div className="absolute right-2 top-11 z-[3]" onClick={() => setMenu(false)}>
						<Menu items={[{ label: "Open board", onSelect: openBoard }, { label: "Close", onSelect: () => stage.close() }]} />
					</div>
				) : null}
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex w-[800px] max-w-full flex-col px-5 pb-5 pt-[26px] phone:px-4 phone:pt-4">
					<h1 className="m-0 flex flex-wrap items-baseline gap-x-3 text-[21px] font-semibold leading-[1.3] text-ink">
						<span>{node.title}</span>
						<span data-ephemeral="" className="text-note font-normal text-muted">ephemeral · {workerName}</span>
					</h1>
					<div data-node-lead="" className="mt-4 flex flex-wrap items-center gap-2">
						{promoting ? (
							<PromoteField node={node} busy={busy} onSend={(name, summary) => void promote(name, summary)} onCancel={() => setPromoting(false)} />
						) : (
							<>
								<Press kind="primary" size="comfortable" icon="arrow_ur" disabled={staged !== undefined} title={staged === undefined ? "Keep this node as a permanent context, with a view, in the sidebar" : `Promotion to "${staged.name}" is staged behind the ask on the Worker's row`} onClick={() => setPromoting(true)}>
									Promote
								</Press>
								<span className="text-note text-muted">{staged === undefined ? "Keeps the node as a permanent context; its sessions move with it." : `Staged as "${staged.name}" · confirm on the Worker's row.`}</span>
							</>
						)}
					</div>
					{refusal === null ? null : <span role="alert" className="mt-2 text-note text-red">{refusal}</span>}
					<section aria-label="Prompt" className="mt-[22px]">
						<h2 className="m-0 text-row-title font-semibold text-ink">Prompt</h2>
						<pre data-node-prompt="" className="mt-2 max-h-[40vh] overflow-auto whitespace-pre-wrap break-words rounded-card border border-line bg-paper-deep px-3 py-2 font-mono text-fact text-ink">{node.prompt}</pre>
					</section>
					<dl data-node-facts="" className="mt-[22px] flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-note text-muted">
						<div className="inline-flex items-center gap-[6px]">
							<dt className="text-faint">model · thinking</dt>
							<dd className="m-0 font-mono text-fact text-ink">{modelLine(node)}</dd>
						</div>
						<div className="inline-flex items-center gap-[6px]">
							<dt className="text-faint">context</dt>
							<dd className="m-0 font-mono text-fact">{node.contextId}</dd>
						</div>
					</dl>
					{node.actions.length === 0 ? null : (
						<section aria-label="Actions" className="mt-[22px]">
							<h2 className="m-0 text-row-title font-semibold text-ink">Actions</h2>
							<ul className="m-0 mt-2 list-none p-0 text-note text-ink">
								{node.actions.map((action) => (
									<li key={action} data-node-action="" className="flex min-h-7 items-center gap-2">
										<span className="font-mono text-fact">{action}</span>
									</li>
								))}
							</ul>
						</section>
					)}
					<section aria-label="Sessions" className="mt-[22px]">
						<h2 className="m-0 text-row-title font-semibold text-ink">Sessions</h2>
						{stays.length === 0 ? (
							<p className="mt-2 text-note text-muted">Nobody has entered yet.</p>
						) : (
							<div className="mt-2 flex flex-col">
								{stays.map((entry) => {
									const stay = stayLife(entry)
									return (
										<button
											key={`${entry.session}:${entry.enteredAt}`}
											type="button"
											data-node-stay={stay.word}
											className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-chip border-0 bg-transparent px-1 py-0 text-left text-note hover:bg-hover"
											title={`Open ${names(entry.session)}${entry.leftAt === undefined ? "" : ` · entered ${entry.enteredAt} · left ${entry.leftAt}`}`}
											onClick={() => openSession(stage, entry.session)}
										>
											<StateDot state={stay.dot} />
											<span className="flex-none text-muted">{stay.word}</span>
											<span className="min-w-0 flex-1 truncate text-ink">{names(entry.session)}</span>
											<span className="flex-none font-mono text-fact text-faint">
												{ageOf(entry.enteredAt, now)} → {entry.leftAt === undefined ? "standing" : ageOf(entry.leftAt, now)}
											</span>
										</button>
									)
								})}
							</div>
						)}
					</section>
					{outcomes.length === 0 ? null : (
						<section aria-label="Outcomes" className="mt-[22px]">
							<h2 className="m-0 text-row-title font-semibold text-ink">Outcomes</h2>
							<ul className="m-0 mt-2 list-none p-0 text-note text-ink">
								{outcomes.map((entry) => (
									<li key={`${entry.session}:${entry.enteredAt}`} data-node-outcome="" className="flex min-h-7 items-start gap-2">
										<span className="flex-none text-muted">{names(entry.session)}</span>
										<span className="min-w-0 flex-1">{entry.outcome}</span>
									</li>
								))}
							</ul>
						</section>
					)}
				</div>
			</div>
		</div>
	)
}

/** The panel over the whole draw: the node found by its key, or the fold. */
export function WorkflowDesk({
	workflows,
	sessions,
	staged,
	names,
	dispatch,
	stage,
	fold,
}: {
	readonly workflows: readonly WorkflowRecord[] | undefined
	readonly sessions: readonly OwnerSession[]
	readonly staged: string
	readonly names: Names
	readonly dispatch: (action: string, input: object) => Promise<object>
	readonly stage: RegionStage
	readonly fold: (message: string) => ReactNode
}) {
	const contextId = workflowOfKey(staged)
	const found = contextId === null ? null : findNode(workflows, contextId)
	if (found === null) return <>{fold("This node is no longer in its Worker's workflow — promoted, redefined, or gone with the Worker.")}</>
	const owner = sessions.find((session) => session.id === found.record.owner)
	return <NodePanel found={found} owner={owner} workerName={names(found.record.owner)} names={names} dispatch={dispatch} stage={stage} />
}
