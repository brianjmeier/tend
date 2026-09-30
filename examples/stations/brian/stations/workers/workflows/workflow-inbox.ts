// workflow-inbox.ts — what the kit reports to Workers: `traversed`, `left`
// and `handed` requests the node stations open to Workers (tend.requests),
// read off Workers' own `ctx.requests`, each recorded in the owner's record
// and its ledger, drawn, then settled; and the deliveries the kit marked on
// disk since the ledger last looked. A node tree written before SDK-08 runs
// the old kit, which files its lines in Workers' old on-disk queue instead:
// those are read there, recorded the same way, and removed, until `define`
// writes the tree again.
import type { StationRequest, StationProps, Tend } from "tend";

import { asRequest } from "../lib/legacy-requests";
import { settleOnce } from "../lib/request-pass";
import { HOW_OF_DELIVERY, isDelivery } from "../messaging/message-delivery";
import { ledgerEntry, type Delivered } from "./workflow-handoff";
import type { WorkflowIo } from "./workflow-io";
import { closeStay, withEdge, withHandoff } from "./workflow-ledger";
import { HANDED, LEFT, TRAVERSED, type HandedLine, type LeftLine, type TraversedLine } from "./workflow-node";
import { entered, left, nodeOf, withNode, type Handoff, type WorkflowRecord } from "./workflow-record";

/** What a handed line's delivery reads as on the ledger; a line from a kit that knew no choice, or one carrying a word this kit does not, mailed. */
const howOfHanded = (delivery: HandedLine["delivery"]): Delivered["how"] => (isDelivery(delivery) ? HOW_OF_DELIVERY[delivery] : "mail");

/** A request whose input the kit wrote as `Input`. */
type Said<Input> = Omit<StationRequest, "input"> & { input: Input };
type Line = { kind: typeof TRAVERSED; request: Said<TraversedLine> } | { kind: typeof LEFT; request: Said<LeftLine> } | { kind: typeof HANDED; request: Said<HandedLine> };

const lineOf = (request: StationRequest): Line | null => {
	if (request.kind === TRAVERSED) return { kind: TRAVERSED, request: request as Said<TraversedLine> };
	if (request.kind === LEFT) return { kind: LEFT, request: request as Said<LeftLine> };
	if (request.kind === HANDED) return { kind: HANDED, request: request as Said<HandedLine> };
	return null;
};

/** The kit's lines waiting for Workers, in the order the daemon took them. */
const linesOf = (waiting: readonly StationRequest[]): Line[] => waiting.flatMap((request) => lineOf(request) ?? []);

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

	/** The kit's lines waiting for Workers, oldest first: each traversal, exit and handing recorded in the record and its ledger, drawn, then settled — the node forgets its answered lines when it next speaks. */
	const record = async (tend: Tend<Region, Card>, line: Line): Promise<void> => {
		const owned = await records.read(line.request.input.owner);
		if (owned === null) return;
		const settled = settleLine(owned, line);
		if (settled !== null) await draw(tend, await records.write(settled));
	};

	/** The old kit's lines, oldest first: each recorded, then its file removed; a line the old Workers already answered only goes. */
	const drainLegacy = async (tend: Tend<Region, Card>): Promise<number> => {
		if (io.legacy === undefined) return 0;
		let drained = 0;
		for (const file of io.legacy.list()) {
			const line = lineOf(asRequest(file));
			if (line === null) continue;
			if (file.outcome.state === "pending") {
				await record(tend, line);
				drained += 1;
			}
			io.legacy.remove(file.id);
		}
		return drained;
	};

	const settleInbox = async (tend: Tend<Region, Card>, ctx: Pick<StationProps, "requests">): Promise<number> => {
		const drained = await drainLegacy(tend);
		const lines = linesOf(ctx.requests);
		for (const line of lines) {
			await record(tend, line);
			/* A line the person refused by hand meanwhile keeps that answer; the rest go on. */
			await settleOnce(tend.requests, line.request.id, { result: {} });
		}
		for (const record of await records.all()) {
			const synced = syncDeliveries(record);
			if (JSON.stringify(synced.handoffs) !== JSON.stringify(record.handoffs)) await records.write(synced);
		}
		return drained + lines.length;
	};

	return { settleInbox };
};
