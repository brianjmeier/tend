// workflow-ledger.ts — the record as it changes under a traversal: the edge
// taken (or drawn, when nobody drew it), the handoff linked into the ledger,
// a closed stay marked with what it owed and did not hand over, and mail
// that reached a session after it had left. Pure transforms over
// WorkflowRecord; the inbox and the moves apply them.
import { workersArrow } from "../lib/workflow-board";
import { nodeOf, type Handoff, type WorkflowEdge, type WorkflowNode, type WorkflowRecord } from "../lib/workflow-record";

/** One arrow per pair (rule 2): the edge that stands, or a new one Workers draws. */
export const withEdge = (record: WorkflowRecord, from: WorkflowNode, to: WorkflowNode, text: "went" | "spawned", taken: { session: string; at: string } | null): WorkflowRecord => {
	const standing = record.edges.find((edge) => edge.from === from.id && edge.to === to.id);
	const edge: WorkflowEdge = standing ?? { from: from.id, to: to.id, shape: workersArrow(record, from, to, text).id, drawn: "workers", text, taken: [] };
	const walked: WorkflowEdge = taken === null ? edge : { ...edge, taken: [...edge.taken, taken] };
	return { ...record, edges: standing === undefined ? [...record.edges, walked] : record.edges.map((candidate) => (candidate === standing ? walked : candidate)) };
};

/** The ledger with one entry, by id: a link settled twice stands once. */
export const withHandoff = (record: WorkflowRecord, entry: Handoff): WorkflowRecord => ({
	...record,
	handoffs: [...(record.handoffs ?? []).filter((candidate) => candidate.id !== entry.id), entry],
});

/** A stay closed in `node`: every outgoing edge whose declared handoff the session did not produce during it is marked (`declared · not handed over`). */
const withUnhanded = (record: WorkflowRecord, node: string, session: string, at: string): WorkflowRecord => {
	const stay = [...(nodeOf(record, node)?.passed ?? [])].reverse().find((entry) => entry.session === session && entry.leftAt === at);
	const since = stay === undefined ? 0 : Date.parse(stay.enteredAt);
	return {
		...record,
		edges: record.edges.map((edge) => {
			if (edge.from !== node || edge.handoff === undefined) return edge;
			const handed = (record.handoffs ?? []).some((handoff) => handoff.edge.from === edge.from && handoff.edge.to === edge.to && handoff.producedBy === session && Date.parse(handoff.at) >= since);
			return handed ? edge : { ...edge, unhanded: [...(edge.unhanded ?? []), { session, at }] };
		}),
	};
};

/** Mail that reached a node after its recipient left is `late` (R3 risk): the stay closed at `at` before the delivery. */
const withLateMail = (record: WorkflowRecord, node: string, session: string, at: string): WorkflowRecord => ({
	...record,
	handoffs: (record.handoffs ?? []).map((handoff) =>
		handoff.edge.to === node && handoff.deliveredTo?.session === session && handoff.deliveredTo.how === "mail" && Date.parse(handoff.deliveredTo.at) > Date.parse(at)
			? { ...handoff, deliveredTo: { ...handoff.deliveredTo, how: "late" } }
			: handoff,
	),
});

/** A stay closed: the handoff it carried linked, what it owed and did not hand over marked, mail that reached it too late marked. */
export const closeStay = (record: WorkflowRecord, node: string, session: string, at: string, carried: Handoff | null): WorkflowRecord =>
	withLateMail(withUnhanded(carried === null ? record : withHandoff(record, carried), node, session, at), node, session, at);
