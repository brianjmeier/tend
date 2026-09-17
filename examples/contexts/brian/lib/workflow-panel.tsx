/**
 * A Worker's workflow on its desk (workflows design v4 §2; "Before it runs"):
 * the plan region — the workflow as a flow diagram: the boxes the Worker
 * drew, each carrying title · model · effort · actions, ports on the left
 * (consumes) and right (produces) edges, connectors whose line style IS the
 * via (move · spawn · send), the handoff riding each connector, an inlet on
 * the target showing where the artefact lands, and one node's brief open in
 * a flyout below — and the node panel the flyout's Open node reaches, keyed
 * `workflow:<node context id>`: the node's title with `ephemeral · <worker>`
 * beside it, the prompt verbatim, `model · effort`, the actions the node
 * declares, what it produces and consumes, the handoffs that reached it, the
 * sessions that passed through it and their outcomes, and Promote as the lead
 * press. Every fact is read off `WorkerRegion.workflows`, the record the
 * context projects; nothing here writes anything but the one verb.
 *
 * A node has no state of its own past what its stays say: pending until
 * someone enters, working while someone stands in it, done once every stay
 * closed, failed when a stay's outcome says so (the board's rule 3). The
 * workflow's headline is one over all of them (v4 §4) and the frame legend is
 * the one place it appears in the drawing.
 */

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import { ageOf, Chip, cx, Icon, IconButton, Menu, Press, sessionKey, StateDot, useDismiss, useNow, useScreen, useSessionAffordances, type LifeState, type RegionStage, type SessionAffordances } from "tend/kit"

import { messageOf } from "./errors"
import { arrowHead, BOX, FLYOUT_W, forkPath, PHONE, planLayout, softPath, stackLayout, type PlacedNode, type PlanLayout, type PlanRoute, type Port, type StackedNode, type StackLayout } from "./workflow-diagram"
import { handoffHeader, handoffSection, isFailure, isRunning, nodeState, shortModel, workflowName, type NodeState } from "./workflow-plan"
import type { ArtefactKind, Handoff, PassedEntry, WorkflowEdge, WorkflowNode, WorkflowRecord } from "./workflow-record"

const PREFIX = "workflow:"

/** The desk key of a node's panel: its context id, which is unique across
 *  every Worker's workflow where the node's own id is not. */
export const workflowKey = (contextId: string): string => `${PREFIX}${contextId}`
export const workflowOfKey = (key: string): string | null => (key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null)

const PLAN_PREFIX = "plan:"

/** The desk key a workflow's row opens: the owner's desk, landed on its plan. */
export const planKey = (owner: string): string => `${PLAN_PREFIX}${owner}`
export const planOfKey = (key: string): string | null => (key.startsWith(PLAN_PREFIX) ? key.slice(PLAN_PREFIX.length) : null)

export type NodeHeadline = NodeState
export type NodeLife = { readonly headline: NodeHeadline; readonly dot: LifeState }

const DOT_OF: Record<NodeState, LifeState> = { working: "working", failed: "broken", done: "settled", pending: "resting" }

/** The board's rule 3, in the desk's words. */
export const nodeLife = (node: WorkflowNode): NodeLife => {
	const headline = nodeState(node)
	return { headline, dot: DOT_OF[headline] }
}

/** One stay's headline: standing, or how it went. */
export const stayLife = (entry: PassedEntry): NodeLife => {
	if (entry.leftAt === undefined) return { headline: "working", dot: "working" }
	if (isFailure(entry)) return { headline: "failed", dot: "broken" }
	return { headline: "done", dot: "settled" }
}

export type UnitHeadline = "planned" | "ready" | "running" | "failed" | "done"
export type UnitLife = { readonly headline: UnitHeadline; readonly dot: LifeState }


/** The workflow's one headline (v4 §4 rule 2), most pressing first: failed ·
 *  running · planned · ready · done. `ready` wears the resting dot — lock is
 *  a fact to see, not a green. */
export const unitLife = (record: WorkflowRecord): UnitLife => {
	const lives = record.nodes.map(nodeLife)
	if (lives.some((life) => life.headline === "failed")) return { headline: "failed", dot: "broken" }
	if (lives.some((life) => life.headline === "working")) return { headline: "running", dot: "working" }
	if (!record.nodes.every(isRunning)) return { headline: "planned", dot: "resting" }
	if (record.nodes.length > 0 && record.nodes.every((node) => node.passed.length > 0)) return { headline: "done", dot: "settled" }
	return { headline: "ready", dot: "resting" }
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

/** The box's `model · effort`: the model by its name alone, the way the composer's chip spells it. */
export const modelShort = (node: Pick<WorkflowNode, "model" | "thinkingLevel">): string => modelLine({ ...node, ...(node.model === undefined ? {} : { model: shortModel(node.model) }) })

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

/* ————— the plan: the workflow as a flow diagram, before and while it runs (v4 §2; "Before it runs") ————— */

const titleOf = (record: WorkflowRecord, id: string): string => record.nodes.find((node) => node.id === id)?.title ?? id

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`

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

/** The edges that reach a node as mail — what arrives later, once someone stands there. */
const mailsInto = (record: WorkflowRecord, node: WorkflowNode): readonly WorkflowEdge[] => record.edges.filter((edge) => edge.to === node.id && edge.handoff?.inject === "mail")

/* The drawing's colours, by token: planned = line_strong, ready = ink, taken
   = green, drawn by Workers = amber, failed = brick. One tone per box and per
   edge; the same tone strokes the connector, borders the box and its ports,
   and colours the plane. */
type Tone = "planned" | "ink" | "green" | "amber" | "brick"
const STROKE: Readonly<Record<Tone, string>> = { planned: "stroke-line-strong", ink: "stroke-ink", green: "stroke-green", amber: "stroke-amber", brick: "stroke-brick" }
const BORDER: Readonly<Record<Tone, string>> = { planned: "border-line-strong", ink: "border-ink", green: "border-green", amber: "border-amber", brick: "border-brick" }
const TEXT: Readonly<Record<Tone, string>> = { planned: "text-muted", ink: "text-ink", green: "text-green", amber: "text-amber", brick: "text-brick" }

export const boxTone = (node: WorkflowNode, unit: UnitLife): Tone => {
	if (nodeLife(node).headline === "failed") return "brick"
	return unit.headline === "planned" ? "planned" : "ink"
}

export const edgeTone = (edge: WorkflowEdge, unit: UnitLife): Tone => {
	if (edge.taken.length > 0) return "green"
	if (unit.headline === "planned") return "planned"
	return edge.drawn === "workers" ? "amber" : "ink"
}

/* The kind marks the kit lacks, drawn as lucide draws them at one weight:
   three short lines for text, two sheets for files. */
const KIND_PATHS: Readonly<Record<ArtefactKind, ReactNode>> = {
	text: (
		<>
			<path d="M17 6.1H3" />
			<path d="M21 12.1H3" />
			<path d="M15.1 18H3" />
		</>
	),
	file: (
		<>
			<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
			<path d="M14 2v4a2 2 0 0 0 2 2h4" />
		</>
	),
	files: (
		<>
			<path d="M20 7h-3a2 2 0 0 1-2-2V2" />
			<path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" />
			<path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" />
		</>
	),
}

function KindGlyph({ kind, size = 11, className }: { readonly kind: ArtefactKind; readonly size?: number; readonly className?: string }) {
	if (kind === "file") return <Icon name="file" size={size} className={className} />
	return (
		<svg data-kind={kind} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx("block flex-none", className)}>
			{KIND_PATHS[kind]}
		</svg>
	)
}

/** A port pill straddling a box edge: kind glyph · name, in mono. */
function PortPill({ port, side, tone, top }: { readonly port: Port; readonly side: "in" | "out"; readonly tone: Tone; readonly top: number }) {
	return (
		<span data-plan-port={side} className={cx("absolute inline-flex h-[18px] min-w-[64px] items-center justify-center gap-1 whitespace-nowrap rounded-[9px] border bg-surface px-[6px] font-mono text-[10px] text-ink", BORDER[tone], side === "in" ? "-left-[6px]" : "-right-[6px]")} style={{ top }}>
			<KindGlyph kind={port.kind} size={10} className="text-muted" />
			{port.name}
		</span>
	)
}

/** The box's inlet: where what arrives lands — the fenced heading the prompt will carry, or the path in the workspace. Mail shows beside its port instead. */
function Inlet({ ports }: { readonly ports: readonly Port[] }) {
	const prompt = ports.find((port) => port.inject === "prompt")
	if (prompt !== undefined) {
		return (
			<div data-plan-inlet="prompt" className="absolute left-[10px] right-[10px] top-[29px] flex items-center font-mono text-[9.5px] text-muted">
				<span className="truncate rounded-[3px] bg-paper-deep px-[5px] py-px">## From {prompt.from?.title ?? "?"}: {prompt.name}</span>
			</div>
		)
	}
	const workspace = ports.find((port) => port.inject === "workspace")
	if (workspace !== undefined) {
		return (
			<div data-plan-inlet="workspace" className="absolute left-[10px] right-[10px] top-[29px] flex items-center gap-[5px] font-mono text-[9.5px] text-muted">
				<Icon name="file" size={10} className="text-faint" />
				<span className="truncate">{workspace.path ?? "<path>"}</span>
			</div>
		)
	}
	return null
}

function Occupants({ names, occupants, top }: { readonly names: Names; readonly occupants: readonly string[]; readonly top: number }) {
	if (occupants.length === 0) return null
	return (
		<div data-plan-occupant="" className="absolute left-[10px] right-[10px] flex items-center gap-[5px] text-[10.5px] leading-[14px] text-ink" style={{ top }}>
			<StateDot state="working" size={6} />
			<span className="truncate">{occupants.map(names).join(", ")}</span>
		</div>
	)
}

/** The one glyph a box carries: its brief, as a flyout. */
function BriefGlyph({ node, open, onToggle, className }: { readonly node: WorkflowNode; readonly open: boolean; readonly onToggle: () => void; readonly className?: string }) {
	return <IconButton name="file" label={`${open ? "Close" : "Open"} the ${node.title} brief`} size={12} box={20} tone={open ? "muted" : "faint"} active={open} className={cx("absolute right-[6px] top-[6px]", className)} onClick={onToggle} />
}

function NodeBox({ placed, boxH, tone, names, open, onToggle }: { readonly placed: PlacedNode; readonly boxH: number; readonly tone: Tone; readonly names: Names; readonly open: boolean; readonly onToggle: () => void }) {
	const { node } = placed
	const inlet = placed.consumes.some((port) => port.inject !== undefined && port.inject !== "mail")
	const metaTop = inlet ? 50 : 30
	const mail = placed.consumes.find((port) => port.inject === "mail")
	return (
		<div data-plan-node={nodeLife(node).headline} data-plan-node-id={node.id} className={cx("absolute rounded-card border-[1.5px] bg-surface", BORDER[tone])} style={{ left: placed.x, top: placed.y, width: BOX.w, height: boxH }}>
			<div className="absolute left-[10px] right-[30px] top-2 truncate text-[12.5px] font-semibold text-ink">{node.title}</div>
			<BriefGlyph node={node} open={open} onToggle={onToggle} />
			<Inlet ports={placed.consumes} />
			<div data-plan-model="" className="absolute left-[10px] whitespace-nowrap font-mono text-[10.5px] text-muted" style={{ top: metaTop }}>
				{modelShort(node)}
			</div>
			{node.actions.length === 0 ? null : (
				<div data-plan-actions="" className="absolute left-[10px] flex gap-1" style={{ top: metaTop + 18 }}>
					{node.actions.map((action) => <Chip key={action}>{action}</Chip>)}
				</div>
			)}
			<Occupants names={names} occupants={node.occupants} top={boxH - 20} />
			{placed.consumes.map((port) => <PortPill key={`in:${port.name}`} port={port} side="in" tone={tone} top={port.y - 9} />)}
			{placed.produces.map((port) => <PortPill key={`out:${port.name}`} port={port} side="out" tone={tone} top={port.y - 9} />)}
			{mail === undefined ? null : (
				<span data-plan-inlet="mail" className="absolute left-[64px] text-muted" style={{ top: mail.y - 6 }}>
					<Icon name="send" size={11} />
				</span>
			)}
		</div>
	)
}

/** One connector: the via as the line — solid with a hollow session-dot
 *  for move, a hollow root with an open branch for spawn, a 4/4 dash for
 *  send — ending in the board's open tip. */
function Connector({ route, tone, down = false }: { readonly route: Pick<PlanRoute, "edge" | "via" | "points" | "mark"> & { readonly shape: string }; readonly tone: Tone; readonly down?: boolean }) {
	const { via, points, mark } = route
	return (
		<g data-plan-edge={via} data-plan-route={route.shape} data-plan-taken={route.edge.taken.length > 0 ? "" : undefined} className={STROKE[tone]}>
			<path d={softPath(points)} strokeDasharray={via === "send" ? "4 4" : undefined} />
			<path d={arrowHead(points)} />
			{via === "move" ? <circle cx={mark[0]} cy={mark[1]} r={3.5} className="fill-surface" /> : null}
			{via === "spawn" ? (
				<>
					<path d={forkPath(mark, down)} />
					<circle cx={mark[0]} cy={mark[1]} r={3.5} className="fill-surface" />
				</>
			) : null}
		</g>
	)
}

/** The handoff riding a connector: name above in mono, `→ inject` below; on a loop, plane · name · inject sit on the line. */
function RouteLabel({ route, tone }: { readonly route: PlanRoute; readonly tone: Tone }) {
	const handoff = route.edge.handoff
	if (handoff === undefined) return null
	if (route.label.inline) {
		return (
			<span data-plan-label={handoff.name} className="absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-[6px] whitespace-nowrap bg-surface px-[3px]" style={{ left: route.label.x, top: route.label.y }}>
				{route.via === "send" ? <Icon name="send" size={12} className={TEXT[tone]} /> : null}
				<span className="font-mono text-[10.5px] text-ink">{handoff.name}</span>
				<span className="text-[11px] text-muted">→ {handoff.inject}</span>
			</span>
		)
	}
	return (
		<>
			<span data-plan-label={handoff.name} className="absolute -translate-x-1/2 whitespace-nowrap bg-surface px-[3px] font-mono text-[10.5px] text-ink" style={{ left: route.label.x, top: route.label.y - 22 }}>
				{handoff.name}
			</span>
			<span className="absolute -translate-x-1/2 whitespace-nowrap bg-surface px-[3px] text-[11px] text-muted" style={{ left: route.label.x, top: route.label.y + 8 }}>
				→ {handoff.inject}
			</span>
			{route.via === "send" ? (
				<span className={cx("absolute -translate-x-1/2 -translate-y-1/2 bg-surface px-[3px]", TEXT[tone])} style={{ left: route.mark[0], top: route.mark[1] }}>
					<Icon name="send" size={12} />
				</span>
			) : null}
		</>
	)
}

/** The frame's legend: `○ planned · grooming workflow · 3 nodes · 3 edges` — the one state word in the drawing. */
function FrameLabel({ record, unit, left }: { readonly record: WorkflowRecord; readonly unit: UnitLife; readonly left: number }) {
	return (
		<span className="absolute -top-[9px] inline-flex items-center gap-[6px] whitespace-nowrap bg-surface px-[6px] text-[11px] tracking-[.05em] text-muted" style={{ left }}>
			{unit.headline === "planned" || unit.headline === "ready" ? <span aria-hidden="true" data-plan-dot="hollow" className="inline-block h-[7px] w-[7px] flex-none rounded-full border-[1.5px] border-faint" /> : <StateDot state={unit.dot} />}
			<span data-plan-head="">{unit.headline}</span>
			<span className="text-faint">·</span>
			<span className="font-semibold text-ink">{workflowName(record)}</span>
			<span className="text-faint">·</span>
			<span className="font-mono text-[10.5px]">{plural(record.nodes.length, "node")} · {plural(record.edges.length, "edge")}</span>
		</span>
	)
}

const Frame = () => <div aria-hidden="true" className="absolute inset-0 rounded-pane border-[1.5px] border-line-strong" />

const SVG_STROKE = { fill: "none", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const

/** The desk-sized drawing: boxes in a row, connectors between their ports. */
function FlowDiagram({ record, unit, layout, names, open, onToggle }: { readonly record: WorkflowRecord; readonly unit: UnitLife; readonly layout: PlanLayout; readonly names: Names; readonly open: string | null; readonly onToggle: (id: string) => void }) {
	return (
		<div className="relative" style={{ width: layout.width, height: layout.height }}>
			<Frame />
			<FrameLabel record={record} unit={unit} left={12} />
			<svg aria-hidden="true" className="absolute left-0 top-0" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} {...SVG_STROKE}>
				{layout.routes.map((route) => <Connector key={`${route.edge.from}:${route.edge.to}`} route={route} tone={edgeTone(route.edge, unit)} />)}
			</svg>
			{layout.routes.map((route) => <RouteLabel key={`${route.edge.from}:${route.edge.to}`} route={route} tone={edgeTone(route.edge, unit)} />)}
			{layout.nodes.map((placed) => <NodeBox key={placed.node.id} placed={placed} boxH={layout.boxH} tone={boxTone(placed.node, unit)} names={names} open={open === placed.node.id} onToggle={() => onToggle(placed.node.id)} />)}
		</div>
	)
}

/** Where a consumed artefact lands, in the phone's one line. */
const whereOf = (port: Port): string => {
	if (port.inject === "prompt") return `## From ${port.from?.title ?? "?"}: ${port.name}`
	if (port.inject === "workspace") return port.path ?? "<path>"
	if (port.inject === "mail") return `mail from ${port.from?.title ?? "?"}`
	return "from the brief"
}

function StackedBox({ placed, tone, names, open, onToggle }: { readonly placed: StackedNode; readonly tone: Tone; readonly names: Names; readonly open: boolean; readonly onToggle: () => void }) {
	const { node } = placed
	return (
		<div data-plan-node={nodeLife(node).headline} data-plan-node-id={node.id} className={cx("absolute rounded-card border-[1.5px] bg-surface", BORDER[tone])} style={{ left: placed.x, top: placed.y, width: placed.w, height: PHONE.h }}>
			<div className="absolute left-[10px] right-[30px] top-2 truncate text-[13px] font-semibold text-ink">{node.title}</div>
			<BriefGlyph node={node} open={open} onToggle={onToggle} />
			<div className="absolute left-[10px] right-[10px] top-[30px] flex flex-col gap-[2px] overflow-hidden whitespace-nowrap font-mono text-[10px] leading-[14px] text-muted">
				{placed.consumes.length === 0 ? (
					<span className="text-faint">starts from the brief</span>
				) : (
					placed.consumes.map((port) => (
						<span key={port.name} data-plan-port="in" data-plan-inlet={port.inject} className="inline-flex items-center gap-[5px]">
							<span className="text-faint">{port.inject === "mail" ? <Icon name="send" size={10} /> : <KindGlyph kind={port.kind} size={10} />}</span>
							{port.name} <span className="text-faint">· {whereOf(port)}</span>
						</span>
					))
				)}
			</div>
			<div className="absolute left-[10px] top-[64px] flex items-center gap-[6px] whitespace-nowrap font-mono text-[10.5px] text-muted">
				<span data-plan-model="">{modelShort(node)}</span>
				{node.actions.length === 0 ? null : (
					<span data-plan-actions="" className="flex gap-1">
						{node.actions.map((action) => <Chip key={action}>{action}</Chip>)}
					</span>
				)}
			</div>
			<div className="absolute bottom-2 right-[10px] flex items-center gap-[5px] font-mono text-[10px] text-ink">
				{placed.produces.map((port) => (
					<span key={port.name} data-plan-port="out" className="inline-flex items-center gap-[5px]">
						<KindGlyph kind={port.kind} size={10} className="text-muted" />
						{port.name}
					</span>
				))}
			</div>
			{node.occupants.length === 0 ? null : (
				<div data-plan-occupant="" className="absolute bottom-2 left-[10px] flex items-center gap-[5px] text-[10.5px] text-ink">
					<StateDot state="working" size={6} />
					<span className="truncate">{node.occupants.map(names).join(", ")}</span>
				</div>
			)}
		</div>
	)
}

/** The phone's drawing: boxes stacked, ports as rows, one spine, the loop up the right margin. */
function StackDiagram({ record, unit, layout, names, open, onToggle }: { readonly record: WorkflowRecord; readonly unit: UnitLife; readonly layout: StackLayout; readonly names: Names; readonly open: string | null; readonly onToggle: (id: string) => void }) {
	return (
		<div className="relative" style={{ width: layout.width, height: layout.height }}>
			<Frame />
			<FrameLabel record={record} unit={unit} left={10} />
			<svg aria-hidden="true" className="absolute left-0 top-0" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} {...SVG_STROKE}>
				{layout.routes.map((route) => <Connector key={`${route.edge.from}:${route.edge.to}`} route={route} tone={edgeTone(route.edge, unit)} down />)}
			</svg>
			{layout.routes.map((route) => {
				const handoff = route.edge.handoff
				if (handoff === undefined) return null
				const tone = edgeTone(route.edge, unit)
				return (
					<Fragment key={`${route.edge.from}:${route.edge.to}`}>
						<span data-plan-label={handoff.name} className="absolute inline-flex items-baseline gap-2 whitespace-nowrap" style={{ left: route.label.x, top: route.label.y }}>
							<span className="font-mono text-[10.5px] text-ink">{handoff.name}</span>
							<span className="text-[11px] text-muted">→ {handoff.inject}</span>
						</span>
						{route.via === "send" ? (
							<span className={cx("absolute -translate-x-1/2 -translate-y-1/2 bg-surface py-[2px]", TEXT[tone])} style={{ left: route.mark[0], top: route.mark[1] }}>
								<Icon name="send" size={12} />
							</span>
						) : null}
					</Fragment>
				)
			})}
			{layout.nodes.map((placed) => <StackedBox key={placed.node.id} placed={placed} tone={boxTone(placed.node, unit)} names={names} open={open === placed.node.id} onToggle={() => onToggle(placed.node.id)} />)}
		</div>
	)
}

function Eyebrow({ children }: { readonly children: ReactNode }) {
	return <span className="text-eyebrow uppercase text-muted">{children}</span>
}

/** The brief, as a flyout under the diagram with a caret to its box: the
 *  standing brief, then what a session sees on arrival — the composed prompt
 *  with its fenced sections — and what reaches it later by mail. */
function BriefFlyout({ record, node, stage, left, caret, onClose }: { readonly record: WorkflowRecord; readonly node: WorkflowNode; readonly stage: RegionStage; readonly left: number; readonly caret: number; readonly onClose: () => void }) {
	const arrival = arrivalText(record, node)
	const mails = mailsInto(record, node)
	return (
		<div data-plan-brief={node.id} className="relative max-w-full rounded-pane bg-surface shadow-pop" style={{ width: FLYOUT_W, marginLeft: left }}>
			<span aria-hidden="true" className="absolute -top-[6px] h-3 w-3 rotate-45 bg-surface shadow-[-1px_-1px_0_var(--color-line)]" style={{ left: caret }} />
			<div className="flex h-9 items-center gap-2 border-b border-line pl-3 pr-[6px]">
				<span className="truncate text-[13px] font-semibold text-ink">{node.title}</span>
				<span className="truncate font-mono text-[10.5px] text-muted">{modelShort(node)}</span>
				<span className="flex-1" />
				<Press kind="ghost" size="sm" icon="external" title={`Open the ${node.title} node`} onClick={() => stage.open(workflowKey(node.contextId))}>
					Open node
				</Press>
				<IconButton name="x" label="Close the brief" size={12} box={24} onClick={onClose} />
			</div>
			<div className="flex flex-col px-3 pb-3 pt-[10px]">
				<Eyebrow>standing brief</Eyebrow>
				<p data-plan-prompt="" className="m-0 mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-[1.5] text-ink">{node.prompt}</p>
				{arrival === null && mails.length === 0 ? null : (
					<section aria-label="What a session sees on arrival" data-plan-arrival="" className="mt-3 flex flex-col border-t border-line pt-[10px]">
						<Eyebrow>on arrival</Eyebrow>
						{arrival === null ? null : <pre className="m-0 mt-2 max-h-[40vh] overflow-auto whitespace-pre-wrap break-words rounded-[6px] bg-paper-deep px-[10px] py-2 font-mono text-fact leading-[1.55] text-ink">{arrival}</pre>}
						{mails.map((edge) => (
							<span key={`${edge.from}:${edge.to}`} data-plan-mail="" className="mt-2 flex items-center gap-[6px] text-[11.5px] text-muted">
								<Icon name="send" size={12} />
								<span>
									later, when {titleOf(record, edge.from)} hands over: <span className="font-mono text-[10.5px]">{handoffHeader({ name: edge.handoff!.name, from: edge.from, to: edge.to })}</span>
								</span>
							</span>
						))}
					</section>
				)}
			</div>
		</div>
	)
}

/** A 30×14 line in the key: the via's own style. */
function KeyLine({ dashed = false, fork = false }: { readonly dashed?: boolean; readonly fork?: boolean }) {
	return (
		<svg width={30} height={14} viewBox="0 0 30 14" aria-hidden="true" className="block flex-none stroke-muted" {...SVG_STROKE}>
			<path d="M1 5H27" strokeDasharray={dashed ? "4 4" : undefined} />
			<path d={arrowHead([[1, 5], [28, 5]])} />
			{fork ? (
				<>
					<path d="M7 5q6 0 9 6l3 3" />
					<circle cx={7} cy={5} r={3} className="fill-surface" />
				</>
			) : (
				<circle cx={13} cy={5} r={3} className="fill-surface" />
			)}
		</svg>
	)
}

/** The six marks, named once: move · spawn · send · text · file · files. */
function KeyRow() {
	const item = (mark: ReactNode, word: string) => (
		<span key={word} className="inline-flex items-center gap-[6px]">
			{mark}
			<span>{word}</span>
		</span>
	)
	return (
		<div data-plan-key="" className="flex flex-wrap items-center justify-center gap-x-[18px] gap-y-2 whitespace-nowrap font-mono text-[10.5px] text-muted">
			{item(<KeyLine />, "move")}
			{item(<KeyLine fork />, "spawn")}
			{item(<KeyLine dashed />, "send")}
			<span className="text-faint">·</span>
			{item(<KindGlyph kind="text" />, "text")}
			{item(<KindGlyph kind="file" />, "file")}
			{item(<KindGlyph kind="files" />, "files")}
		</div>
	)
}

const GRID = "bg-[radial-gradient(circle,var(--color-line-strong)_0.8px,transparent_0.9px)] bg-[length:22px_22px]"

/** The width a box is drawn in, as the box reports it. */
const useMeasuredWidth = (): [RefObject<HTMLDivElement | null>, number | null] => {
	const ref = useRef<HTMLDivElement>(null)
	const [width, setWidth] = useState<number | null>(null)
	useEffect(() => {
		const element = ref.current
		if (element === null || typeof ResizeObserver === "undefined") return
		const observer = new ResizeObserver((entries) => {
			const entry = entries[0]
			if (entry !== undefined) setWidth(entry.contentRect.width)
		})
		observer.observe(element)
		return () => observer.disconnect()
	}, [])
	return [ref, width]
}

const PLAN_MARGIN = 12

/** The desk's `plan` region: the workflow as a flow diagram — the same boxes
 *  the Worker drew, carrying their plan; connectors whose style is the via;
 *  the handoff riding each; one node's brief open below. At lock nothing
 *  moves: outlines go muted → ink, connectors take colour, session dots
 *  appear. Under 600px the boxes stack down one spine. */
export function WorkflowPlan({ record, stage, names = (id) => id }: { readonly record: WorkflowRecord; readonly stage: RegionStage; readonly names?: Names }) {
	const unit = unitLife(record)
	const phone = useScreen().kind === "phone"
	const [root, width] = useMeasuredWidth()
	const [open, setOpen] = useState<string | null>(null)
	const toggle = (id: string) => setOpen((held) => (held === id ? null : id))
	const opened = open === null ? null : record.nodes.find((node) => node.id === open) ?? null
	const stacked = phone || (width !== null && width < 600)
	const inner = width === null ? null : Math.max(0, width - PLAN_MARGIN * 2)
	/* The layout is the record's and the width's: a toggle or a hover redraws nothing of it. */
	const { flow, stack } = useMemo(() => ({
		flow: stacked ? null : planLayout(record),
		stack: stacked ? stackLayout(record, Math.max(240, inner ?? 366)) : null,
	}), [record, stacked, inner])
	const scale = flow === null || inner === null ? 1 : Math.min(1, inner / flow.width)
	/* The flyout's caret points at the open box's file glyph; the flyout
	   itself stays inside the drawing's width. */
	const glyphX = (() => {
		if (opened === null) return 0
		if (flow !== null) {
			const placed = flow.nodes.find((placed) => placed.node.id === opened.id)
			return placed === undefined ? 0 : (placed.x + BOX.w - 16) * scale
		}
		const placed = stack?.nodes.find((placed) => placed.node.id === opened.id)
		return placed === undefined ? 0 : placed.x + placed.w - 16
	})()
	const drawnWidth = flow !== null ? flow.width * scale : (stack?.width ?? 0)
	const flyoutLeft = Math.max(0, Math.min(glyphX - FLYOUT_W / 2, drawnWidth - FLYOUT_W))
	return (
		<div ref={root} data-desk-plan={record.owner} data-plan-headline={unit.headline} data-plan-layout={stacked ? "stacked" : "flow"} className={cx("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-surface", GRID)}>
			<div className="flex min-h-full flex-col gap-[14px] pb-3 pt-[22px]" style={{ paddingInline: PLAN_MARGIN }}>
				{flow !== null ? (
					<div data-plan-scale={scale.toFixed(2)} style={{ width: flow.width * scale, height: flow.height * scale }}>
						<div className="origin-top-left" style={{ width: flow.width, height: flow.height, transform: scale === 1 ? undefined : `scale(${scale})` }}>
							<FlowDiagram record={record} unit={unit} layout={flow} names={names} open={open} onToggle={toggle} />
						</div>
					</div>
				) : null}
				{stack !== null ? <StackDiagram record={record} unit={unit} layout={stack} names={names} open={open} onToggle={toggle} /> : null}
				{opened === null ? null : <BriefFlyout record={record} node={opened} stage={stage} left={flyoutLeft} caret={Math.max(8, Math.min(FLYOUT_W - 20, glyphX - flyoutLeft - 6))} onClose={() => setOpen(null)} />}
				<div className="mt-auto pt-2">
					<KeyRow />
				</div>
			</div>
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
		<div data-desk={workflowKey(node.contextId)} data-node-state={life.headline} className="flex min-h-0 flex-1 flex-col">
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
	const contextId = workflowOfKey(staged)
	const found = contextId === null ? null : findNode(workflows, contextId)
	if (found === null) return <>{fold("This node is no longer in its Worker's workflow — promoted, redefined, or gone with the Worker.")}</>
	const owner = sessions.find((session) => session.id === found.record.owner)
	return <NodePanel found={found} owner={owner} workerName={names(found.record.owner)} names={names} dispatch={dispatch} stage={stage} />
}
