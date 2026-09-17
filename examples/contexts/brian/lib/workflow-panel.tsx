/**
 * A Worker's workflow on its desk (workflows design v4 §2): the plan region
 * — the unit's one word, its nodes with model · effort · actions ·
 * produces → consumes and the prompt each opens to, its edges with how a
 * session crosses and what flows — and the node panel a node row opens,
 * keyed `workflow:<node context id>`: the node's title with `ephemeral ·
 * <worker>` beside it, the prompt verbatim, `model · effort`, the actions
 * the node declares, what it produces and consumes, the handoffs that
 * reached it, the sessions that passed through it and their outcomes, and
 * Promote as the lead press. Every fact is read off
 * `WorkerRegion.workflows`, the record the context projects; nothing here
 * writes anything but the one verb.
 *
 * A node has no state of its own past what its stays say: pending until
 * someone enters, working while someone stands in it, done once every stay
 * closed, failed when a stay's outcome says so (the board's rule 3). The
 * workflow's word is one over all of them (v4 §4).
 */

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { ageOf, Icon, IconButton, Menu, Press, sessionKey, StateDot, useDismiss, useNow, useSessionAffordances, type IconName, type LifeState, type RegionStage, type SessionAffordances } from "tend/kit"

import { messageOf } from "./errors"
import { edgeVia, handoffSection, workflowName } from "./workflow-plan"
import type { EdgeVia, Handoff, PassedEntry, WorkflowEdge, WorkflowNode, WorkflowRecord } from "./workflow-record"

const PREFIX = "workflow:"

/** The desk key of a node's panel: its context id, which is unique across
 *  every Worker's workflow where the node's own id is not. */
export const workflowKey = (contextId: string): string => `${PREFIX}${contextId}`
export const workflowOfKey = (key: string): string | null => (key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null)

const PLAN_PREFIX = "plan:"

/** The desk key a workflow's row opens: the owner's desk, landed on its plan. */
export const planKey = (owner: string): string => `${PLAN_PREFIX}${owner}`
export const planOfKey = (key: string): string | null => (key.startsWith(PLAN_PREFIX) ? key.slice(PLAN_PREFIX.length) : null)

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

export type UnitWord = "planned" | "ready" | "running" | "failed" | "done"
export type UnitLife = { readonly word: UnitWord; readonly dot: LifeState }

const isActivated = (node: WorkflowNode): boolean => node.activated !== null && node.activated.digest === node.digest

/** The workflow's one word (v4 §4 rule 2), most pressing first: failed ·
 *  running · planned · ready · done. `ready` wears the resting dot — lock is
 *  a fact to see, not a green. */
export const unitLife = (record: WorkflowRecord): UnitLife => {
	const lives = record.nodes.map(nodeLife)
	if (lives.some((life) => life.word === "failed")) return { word: "failed", dot: "broken" }
	if (lives.some((life) => life.word === "working")) return { word: "running", dot: "working" }
	if (!record.nodes.every(isActivated)) return { word: "planned", dot: "resting" }
	if (record.nodes.length > 0 && record.nodes.every((node) => node.passed.length > 0)) return { word: "done", dot: "settled" }
	return { word: "ready", dot: "resting" }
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

/** `model · effort`, whichever the node names; the Worker's own when neither. */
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

/** The handoffs that reached or left a node, newest first. */
export const handoffsOf = (record: WorkflowRecord, node: WorkflowNode): readonly Handoff[] =>
	[...(record.handoffs ?? [])].filter((handoff) => handoff.edge.to === node.id || handoff.edge.from === node.id).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

/** `findings ← Research · 21m · delivered · prompt` · `diff → Review · 6m · stored`. */
export const handoffLineOf = (record: WorkflowRecord, node: WorkflowNode, handoff: Handoff, now: number): string => {
	const other = handoff.edge.to === node.id ? `← ${titleOf(record, handoff.edge.from)}` : `→ ${titleOf(record, handoff.edge.to)}`
	const delivery = handoff.deliveredTo === undefined ? "stored" : `delivered · ${handoff.deliveredTo.how}`
	return `${handoff.name} ${other} · ${ageOf(handoff.at, now)} · ${delivery}`
}

/* ————— the plan: the workflow as a shape, before and while it runs (v4 §2) ————— */

const VIA_GLYPH: Readonly<Record<EdgeVia, IconName>> = { move: "arrow_ur", spawn: "split", send: "send" }
const VIA_TITLE: Readonly<Record<EdgeVia, string>> = { move: "the session moves on", spawn: "a sub-worker is spawned into the target", send: "a message reaches whoever stands there" }

const titleOf = (record: WorkflowRecord, id: string): string => record.nodes.find((node) => node.id === id)?.title ?? id

/** `findings → ·` · `diff → findings`: what a node hands on, what it takes in. */
export const flowLine = (node: WorkflowNode): string => {
	const produces = (node.produces ?? []).map((artefact) => artefact.name)
	const consumes = node.consumes ?? []
	return `${produces.length === 0 ? "·" : produces.join(", ")} → ${consumes.length === 0 ? "·" : consumes.join(", ")}`
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`

/** The edge's own line: what flows and how it lands, or the bare crossing. */
export const handoffLine = (edge: WorkflowEdge, record: WorkflowRecord): string | null => {
	if (edge.handoff === undefined) return null
	const from = record.nodes.find((node) => node.id === edge.from)
	const kind = from?.produces?.find((artefact) => artefact.name === edge.handoff?.name)?.kind
	return [edge.handoff.name, kind, edge.handoff.inject, edge.handoff.path].filter((part): part is string => part !== undefined).join(" · ")
}

/** The edges that land something in a node's prompt, with the artefact each carries. */
const arrivalsInto = (record: WorkflowRecord, node: WorkflowNode): readonly { readonly edge: WorkflowEdge; readonly from: WorkflowNode }[] =>
	record.edges.flatMap((edge) => {
		const from = record.nodes.find((candidate) => candidate.id === edge.from)
		if (edge.to !== node.id || edge.handoff === undefined || edge.handoff.inject === "mail" || from === undefined) return []
		return [{ edge, from }]
	})

/** What a session sees on arrival (v4 §1): the prompt, then one section per
 *  handoff that lands in it (R3.2: fenced, the description first) — the body's
 *  place held by `<body>`, the files' by `<paths>`. Null when nothing lands in the prompt. */
export const arrivalText = (record: WorkflowRecord, node: WorkflowNode): string | null => {
	const arrivals = arrivalsInto(record, node)
	if (arrivals.length === 0) return null
	const sections = arrivals.map(({ edge, from }) => {
		const handoff = edge.handoff!
		const artefact = from.produces?.find((candidate) => candidate.name === handoff.name)
		const body = handoff.inject === "workspace" ? `Files: <paths>, written at ${handoff.path ?? "<path>"}` : "<body>"
		return handoffSection({ name: handoff.name, from: from.id, description: artefact?.description ?? "", body })
	})
	return [node.prompt, ...sections].join("\n\n")
}

const MONO = "flex-none font-mono text-fact text-faint"

function PlanNodeRow({ record, node, stage }: { readonly record: WorkflowRecord; readonly node: WorkflowNode; readonly stage: RegionStage }) {
	const [open, setOpen] = useState(false)
	const life = nodeLife(node)
	const arrival = arrivalText(record, node)
	const mails = record.edges.filter((edge) => edge.to === node.id && edge.handoff?.inject === "mail")
	return (
		<div data-plan-node={life.word} className="flex flex-col">
			<div className="flex min-h-8 items-center gap-2 pl-3 pr-3 text-meta">
				<IconButton name={open ? "chevron_d" : "chevron_r"} label={open ? "Fold the prompt" : "Open the prompt"} size={12} box={20} onClick={() => setOpen((held) => !held)} />
				<button type="button" data-plan-node-open="" className="flex min-h-7 min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-2 rounded-chip border-0 bg-transparent px-1 py-[2px] text-left text-meta hover:bg-hover touch:min-h-9" title={`Open the ${node.title} node`} onClick={() => stage.open(workflowKey(node.contextId))}>
					<StateDot state={life.dot} />
					<span className="flex-none text-muted">{life.word}</span>
					<span className="min-w-[6rem] flex-1 truncate text-ink">{node.title}</span>
					<span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 font-mono text-fact text-faint">
						<span data-plan-model="">{modelLine(node)}</span>
						{node.actions.length === 0 ? null : (
							<>
								<span aria-hidden="true">·</span>
								<span data-plan-actions="">{node.actions.join(" · ")}</span>
							</>
						)}
						<span aria-hidden="true">·</span>
						<span data-plan-flow="" className="text-muted">{flowLine(node)}</span>
					</span>
				</button>
			</div>
			{open ? (
				<div className="ml-[42px] mr-3 mb-2 flex flex-col gap-2">
					<pre data-plan-prompt="" className="m-0 max-h-[30vh] overflow-auto whitespace-pre-wrap break-words rounded-card border border-line bg-paper-deep px-3 py-2 font-mono text-fact text-ink">{node.prompt}</pre>
					{arrival === null ? null : (
						<section aria-label="What a session sees on arrival" data-plan-arrival="" className="flex flex-col gap-1">
							<h3 className="m-0 text-meta font-semibold text-ink">What a session sees on arrival</h3>
							<pre className="m-0 max-h-[30vh] overflow-auto whitespace-pre-wrap break-words rounded-card border border-line bg-paper-deep px-3 py-2 font-mono text-fact text-ink">{arrival}</pre>
						</section>
					)}
					{mails.map((edge) => (
						<span key={`${edge.from}:${edge.to}`} data-plan-mail="" className="text-meta text-muted">
							then a message headed <span className="font-mono text-fact text-ink">From {titleOf(record, edge.from)}: {edge.handoff!.name}</span>
						</span>
					))}
				</div>
			) : null}
		</div>
	)
}

function PlanEdgeRow({ record, edge }: { readonly record: WorkflowRecord; readonly edge: WorkflowEdge }) {
	const via = edgeVia(edge)
	const line = handoffLine(edge, record)
	return (
		<div data-plan-edge={via} className="flex min-h-8 items-center gap-2 pl-[44px] pr-3 text-meta">
			<span className="min-w-0 truncate text-ink">{titleOf(record, edge.from)} → {titleOf(record, edge.to)}</span>
			<span className="flex flex-none items-center text-muted" title={`${via} · ${VIA_TITLE[via]}`}>
				<Icon name={VIA_GLYPH[via]} size={12} />
			</span>
			<span className={MONO}>{line ?? via}</span>
			{edge.taken.length === 0 ? null : <span data-plan-taken="" className={MONO}>· went ×{edge.taken.length}</span>}
		</div>
	)
}

/** The desk's `plan` region: the workflow as one unit — its word, its nodes,
 *  its edges — read before `lock` and drawn against while it runs. */
export function WorkflowPlan({ record, stage }: { readonly record: WorkflowRecord; readonly stage: RegionStage }) {
	const unit = unitLife(record)
	return (
		<div data-desk-plan={record.owner} data-plan-word={unit.word} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface">
			<div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-line px-3 text-meta">
				<StateDot state={unit.dot} />
				<span data-plan-head="" className="text-muted">{unit.word}</span>
				<span className="text-faint">·</span>
				<span className="font-semibold text-ink">{workflowName(record)}</span>
				<span className="text-faint">·</span>
				<span className="font-mono text-fact text-faint">{plural(record.nodes.length, "node")} · {plural(record.edges.length, "edge")}</span>
			</div>
			{unit.word === "planned" ? (
				<p data-plan-edits="" className="m-0 px-3 py-2 text-meta text-muted">Edits are the agent's — say it in chat, or move and rename the boxes; <span className="font-mono text-fact">define</span> redraws.</p>
			) : null}
			<div role="list" aria-label={`Nodes · ${record.nodes.length}`} className="flex flex-col py-1">
				{record.nodes.map((node) => <PlanNodeRow key={node.id} record={record} node={node} stage={stage} />)}
			</div>
			{record.edges.length === 0 ? null : (
				<div role="list" aria-label={`Edges · ${record.edges.length}`} className="flex flex-col border-t border-line py-1">
					{record.edges.map((edge) => <PlanEdgeRow key={`${edge.from}:${edge.to}`} record={record} edge={edge} />)}
				</div>
			)}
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
	const produces = node.produces ?? []
	const consumes = node.consumes ?? []
	const handoffs = handoffsOf(record, node)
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
							<dt className="text-faint">model · effort</dt>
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
