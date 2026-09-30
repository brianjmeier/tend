/**
 * The node panel the plan's flyout reaches (workflows design v4 §2), keyed
 * `workflow:<node station id>`: the node's title with `ephemeral · <worker>`
 * beside it, the prompt verbatim, `model · effort`, the actions the node
 * declares, what it produces and consumes, the handoffs that reached it, the
 * sessions that passed through it and their outcomes, and Promote as the lead
 * press — the one verb here. Every fact is read off `WorkerRegion.workflows`.
 */

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { IconButton, Menu, Press, sessionKey, StateDot, useDismiss, useNow, useSessionAffordances, ageOf, type RegionStage, type SessionAffordances } from "tend/kit"

import { messageOf } from "../lib/errors"
import { findNode, handoffLineOf, handoffsOf, modelLine, nodeLife, stayLife, staysOf, workflowKey, workflowOfKey, type Names, type NodeOnRecord } from "./workflow-life"
import type { WorkflowNode, WorkflowRecord } from "./workflow-record"

/* ————— the panel: one node, on the Worker's desk ————— */

/** Take me to a session's place: its own station's desk where the stage
 *  knows the way, this station's desk otherwise. */
const openSession = (stage: RegionStage, sessionId: string) => {
	if (stage.openSession !== undefined) stage.openSession(sessionId, "replace")
	else stage.open(sessionKey(sessionId))
}

/** The inline field beside Promote: the name the permanent station takes
 *  (the node's id until the person types another) and the one sentence the ask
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
			<input aria-label="Station name" className={`${field} w-[10rem] font-mono text-fact`} value={name} disabled={busy} onInput={(event) => setName((event.target as HTMLInputElement).value)} onKeyDown={keys} />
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
	const produces = node.produces ?? []
	const consumes = node.consumes ?? []
	const handoffs = handoffsOf(record, node)
	return (
		<div data-desk={workflowKey(node.stationId)} data-node-state={life.headline} className="flex min-h-0 flex-1 flex-col">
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
					{life.headline}
				</span>
				<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(workflowKey(node.stationId), "beside")} />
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
								<Press kind="primary" size="comfortable" icon="arrow_ur" disabled={staged !== undefined} title={staged === undefined ? "Keep this node as a permanent station, with a view, in the sidebar" : `Promotion to "${staged.name}" is staged behind the ask on the Worker's row`} onClick={() => setPromoting(true)}>
									Promote
								</Press>
								<span className="text-note text-muted">{staged === undefined ? "Keeps the node as a permanent station; its sessions move with it." : `Staged as "${staged.name}" · confirm on the Worker's row.`}</span>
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
							<dt className="text-faint">model · effort</dt>
							<dd className="m-0 font-mono text-fact text-ink">{modelLine(node)}</dd>
						</div>
						<div className="inline-flex items-center gap-[6px]">
							<dt className="text-faint">station</dt>
							<dd className="m-0 font-mono text-fact">{node.stationId}</dd>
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
					{produces.length === 0 && consumes.length === 0 ? null : (
						<section aria-label="Produces and consumes" className="mt-[22px] flex flex-wrap gap-x-8 gap-y-3">
							{produces.length === 0 ? null : (
								<div>
									<h2 className="m-0 text-row-title font-semibold text-ink">Produces</h2>
									<ul className="m-0 mt-2 list-none p-0 text-note text-ink">
										{produces.map((artefact) => (
											<li key={artefact.name} data-node-produces="" className="flex min-h-7 flex-wrap items-center gap-x-2">
												<span className="font-mono text-fact">{artefact.name} · {artefact.kind}</span>
												<span className="text-muted">{artefact.description}</span>
											</li>
										))}
									</ul>
								</div>
							)}
							{consumes.length === 0 ? null : (
								<div>
									<h2 className="m-0 text-row-title font-semibold text-ink">Consumes</h2>
									<ul className="m-0 mt-2 list-none p-0 text-note text-ink">
										{consumes.map((name) => (
											<li key={name} data-node-consumes="" className="flex min-h-7 items-center gap-2">
												<span className="font-mono text-fact">{name}</span>
											</li>
										))}
									</ul>
								</div>
							)}
						</section>
					)}
					{handoffs.length === 0 ? null : (
						<section aria-label="Handoffs" className="mt-[22px]">
							<h2 className="m-0 text-row-title font-semibold text-ink">Handoffs</h2>
							<ul className="m-0 mt-2 list-none p-0 text-note text-ink">
								{handoffs.map((handoff) => (
									<li key={handoff.id} data-node-handoff={handoff.deliveredTo === undefined ? "stored" : "delivered"} className="flex min-h-7 items-center gap-2">
										<span className="font-mono text-fact">{handoffLineOf(record, node, handoff, now)}</span>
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
											data-node-stay={stay.headline}
											className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-chip border-0 bg-transparent px-1 py-0 text-left text-note hover:bg-hover"
											title={`Open ${names(entry.session)}${entry.leftAt === undefined ? "" : ` · entered ${entry.enteredAt} · left ${entry.leftAt}`}`}
											onClick={() => openSession(stage, entry.session)}
										>
											<StateDot state={stay.dot} />
											<span className="flex-none text-muted">{stay.headline}</span>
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
	const stationId = workflowOfKey(staged)
	const found = stationId === null ? null : findNode(workflows, stationId)
	if (found === null) return <>{fold("This node is no longer in its Worker's workflow — promoted, redefined, or gone with the Worker.")}</>
	const owner = sessions.find((session) => session.id === found.record.owner)
	return <NodePanel found={found} owner={owner} workerName={names(found.record.owner)} names={names} dispatch={dispatch} stage={stage} />
}
