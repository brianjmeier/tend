// workflow-inbox.ts — what the kit reports to Workers: `traversed`, `left`
// and `handed` lines in Workers' request inbox, each recorded in the owner's
// record and its ledger, drawn, then forgotten; and the deliveries the kit
// marked on disk since the ledger last looked.
import type { Tend } from "tend";

import { HOW_OF_DELIVERY, isDelivery } from "../lib/message-delivery";
import type { Inbox, Request } from "../lib/requests";
import { ledgerEntry, type Delivered } from "../lib/workflow-handoff";
import type { WorkflowIo } from "../lib/workflow-io";
import { closeStay, withEdge, withHandoff } from "../lib/workflow-ledger";
import { HANDED, LEFT, TRAVERSED, type HandedLine, type LeftLine, type TraversedLine } from "../lib/workflow-node";
import { entered, left, nodeOf, withNode, type Handoff, type WorkflowRecord } from "../lib/workflow-record";

/** What a handed line's delivery reads as on the ledger; a line from a kit that knew no choice, or one carrying a word this kit does not, mailed. */
const howOfHanded = (delivery: HandedLine["delivery"]): Delivered["how"] => (isDelivery(delivery) ? HOW_OF_DELIVERY[delivery] : "mail");

type Line = { kind: typeof TRAVERSED; request: Request<TraversedLine> } | { kind: typeof LEFT; request: Request<LeftLine> } | { kind: typeof HANDED; request: Request<HandedLine> };

const byOpened = (a: Line, b: Line): number => a.request.openedAt.localeCompare(b.request.openedAt) || a.request.id.localeCompare(b.request.id);

/** The kit's lines in the inbox, oldest first. */
const linesOf = (inbox: Inbox): Line[] =>
	[
		...inbox.pending<TraversedLine>(TRAVERSED).map((request): Line => ({ kind: TRAVERSED, request })),
		...inbox.pending<LeftLine>(LEFT).map((request): Line => ({ kind: LEFT, request })),
		...inbox.pending<HandedLine>(HANDED).map((request): Line => ({ kind: HANDED, request })),
	].sort(byOpened);

export const workflowInbox = <Region, Card>(io: WorkflowIo<Region, Card>) => {
	const { records, storeOf, draw } = io;

	/** The ledger entry for a handoff the kit stored, read off its directory; nothing when the directory is gone. */
	const storedEntry = (owner: string, id: string | undefined): Handoff | null => {
		if (id === undefined) return null;
		const stored = storeOf(owner).read(id);
		return stored === null ? null : ledgerEntry(stored);
	};

	/** A session moved to a sibling: the edge taken (drawn if nobody drew it), the stay closed there and opened here with what the kit said it wore. */
	const traversed = (record: WorkflowRecord, input: TraversedLine): WorkflowRecord | null => {
		const from = nodeOf(record, input.from);
		const to = nodeOf(record, input.to);
		if (from === null || to === null) return null;
		const walked = withEdge(record, from, to, "went", { session: input.session, at: input.at });
		const moved = withNode(withNode(walked, from.id, (node) => left(node, input.session, input.at, input.revision, undefined)), to.id, (node) =>
			entered(node, { session: input.session, ...input.restore, enteredAt: input.at, messageRevisionAt: { entered: input.revision ?? 0 } }));
		return closeStay(moved, from.id, input.session, input.at, storedEntry(record.owner, input.handoff));
	};

	/** A session went home: its stay closed with the outcome it gave. */
	const leftHome = (record: WorkflowRecord, input: LeftLine): WorkflowRecord | null => {
		if (nodeOf(record, input.node) === null) return null;
		const gone = withNode(record, input.node, (node) => left(node, input.session, input.at, input.revision, input.outcome));
		return closeStay(gone, input.node, input.session, input.at, storedEntry(record.owner, input.handoff));
	};

	/** `hand` mailed a sibling's occupants: one ledger entry per recipient, late for one who had left. */
	const handed = (record: WorkflowRecord, input: HandedLine): WorkflowRecord | null => {
		const to = nodeOf(record, input.to);
		const stored = storeOf(record.owner).read(input.handoff);
		if (to === null || nodeOf(record, input.from) === null || stored === null) return null;
		const delivered = howOfHanded(input.delivery);
		return input.recipients.reduce((held, recipient, index) => {
			const how: Delivered["how"] = to.occupants.includes(recipient) ? delivered : "late";
			return withHandoff(held, { ...ledgerEntry(stored, index === 0 ? stored.id : `${stored.id}-${index + 1}`), deliveredTo: { session: recipient, at: input.at, how } });
		}, record);
	};

	const settleLine = (record: WorkflowRecord, line: Line): WorkflowRecord | null => {
		if (line.kind === TRAVERSED) return traversed(record, line.request.input);
		if (line.kind === LEFT) return leftHome(record, line.request.input);
		return handed(record, line.request.input);
	};

	/** Deliveries the kit recorded on disk since the ledger last looked (a move's mail handed at arrival). */
	const syncDeliveries = (record: WorkflowRecord): WorkflowRecord => {
		const store = storeOf(record.owner);
		return {
			...record,
			handoffs: (record.handoffs ?? []).map((handoff) => {
				if (handoff.deliveredTo !== undefined) return handoff;
				const stored = store.read(handoff.id);
				return stored?.deliveredTo === undefined ? handoff : { ...handoff, deliveredTo: stored.deliveredTo };
			}),
		};
	};

	/** The kit's lines in Workers' inbox, oldest first: each traversal, exit and handing recorded in the record and its ledger, drawn, then forgotten. */
	const settleInbox = async (tend: Tend<Region, Card>, inbox: Inbox): Promise<number> => {
		const lines = linesOf(inbox);
		for (const line of lines) {
			const record = await records.read(line.request.input.owner);
			if (record !== null) {
				const settled = settleLine(record, line);
				if (settled !== null) await draw(tend, await records.write(settled));
			}
			inbox.settle(line.request.id, { result: {} });
			inbox.forget(line.request.id);
		}
		for (const record of await records.all()) {
			const synced = syncDeliveries(record);
			if (JSON.stringify(synced.handoffs) !== JSON.stringify(record.handoffs)) await records.write(synced);
		}
		return lines.length;
	};

	return { settleInbox };
};
