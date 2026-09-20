/**
 * The plan region of a Worker's desk (workflows design v4 §2; "Before it
 * runs"): the workflow as a flow diagram — the boxes the Worker drew, each
 * carrying title · model · effort · actions, ports on the left (consumes) and
 * right (produces) edges, connectors whose line style IS the via (move ·
 * spawn · send), the handoff riding each connector, an inlet on the target
 * showing where the artefact lands, and one node's brief open in a flyout
 * below. Under 600px the boxes stack down one spine. Every fact is read off
 * the record; nothing here writes.
 */

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"

import { Chip, cx, Icon, IconButton, Press, StateDot, useScreen, type RegionStage } from "tend/kit"

import { arrowHead, BOX, FLYOUT_W, forkPath, PHONE, planLayout, softPath, stackLayout, type PlacedNode, type PlanLayout, type PlanRoute, type Port, type StackedNode, type StackLayout } from "../lib/workflow-diagram"
import { countWord } from "../lib/text"
import { arrivalText, mailsInto, modelShort, nodeLife, titleOf, unitLife, workflowKey, type Names, type UnitLife } from "./workflow-life"
import { handoffHeader, workflowName } from "../lib/workflow-plan"
import type { ArtefactKind, WorkflowEdge, WorkflowNode, WorkflowRecord } from "../lib/workflow-record"

/* ————— the plan: the workflow as a flow diagram, before and while it runs (v4 §2; "Before it runs") ————— */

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
			<span className="font-mono text-[10.5px]">{countWord(record.nodes.length, "node")} · {countWord(record.edges.length, "edge")}</span>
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

/** Where the open box's file glyph is drawn, so the flyout's caret points at it: in the flow, scaled; in the stack, as placed. */
const glyphXOf = (opened: WorkflowNode, flow: PlanLayout | null, stack: StackLayout | null, scale: number): number => {
	if (flow !== null) {
		const placed = flow.nodes.find((candidate) => candidate.node.id === opened.id)
		return placed === undefined ? 0 : (placed.x + BOX.w - 16) * scale
	}
	const placed = stack?.nodes.find((candidate) => candidate.node.id === opened.id)
	return placed === undefined ? 0 : placed.x + placed.w - 16
}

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
	const glyphX = opened === null ? 0 : glyphXOf(opened, flow, stack, scale)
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
