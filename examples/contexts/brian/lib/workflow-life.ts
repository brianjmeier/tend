/**
 * A workflow's words on the desk, pure and browser-safe: the desk keys of a
 * node's panel and of a workflow's plan, a node's and a stay's headline and
 * dot (the board's rule 3 in the desk's words), the workflow's one headline
 * (v4 §4), `model · effort`, the stays in reading order, the handoffs that
 * reached a node and their lines, and what a session sees on arrival.
 */

import { ageOf, type LifeState } from "tend/kit"

import { handoffSection, isFailure, isRunning, nodeState, shortModel, type NodeState } from "./workflow-plan"
import type { Handoff, PassedEntry, WorkflowEdge, WorkflowNode, WorkflowRecord } from "./workflow-record"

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

export type Names = (sessionId: string) => string

/** The handoffs that reached or left a node, newest first. */
export const handoffsOf = (record: WorkflowRecord, node: WorkflowNode): readonly Handoff[] =>
	[...(record.handoffs ?? [])].filter((handoff) => handoff.edge.to === node.id || handoff.edge.from === node.id).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

/** `findings ← Research · 21m · delivered · prompt` · `diff → Review · 6m · stored`. */
export const handoffLineOf = (record: WorkflowRecord, node: WorkflowNode, handoff: Handoff, now: number): string => {
	const other = handoff.edge.to === node.id ? `← ${titleOf(record, handoff.edge.from)}` : `→ ${titleOf(record, handoff.edge.to)}`
	const delivery = handoff.deliveredTo === undefined ? "stored" : `delivered · ${handoff.deliveredTo.how}`
	return `${handoff.name} ${other} · ${ageOf(handoff.at, now)} · ${delivery}`
}

export const titleOf = (record: WorkflowRecord, id: string): string => record.nodes.find((node) => node.id === id)?.title ?? id

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`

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
export const mailsInto = (record: WorkflowRecord, node: WorkflowNode): readonly WorkflowEdge[] => record.edges.filter((edge) => edge.to === node.id && edge.handoff?.inject === "mail")
