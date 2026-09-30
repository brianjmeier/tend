import type { WorkerSummary } from "./lib/worker-projection";
import { boundedLine, exactKeys, isRecord, isTimestamp } from "./lib/decode";
import { listShapeOf, privateListOf } from "./lib/private-list";
import { stateRoot } from "./lib/private-state";
import { CONFIRMED_KINDS, REASON_AT_MOST, type ConfirmedKind, type ConfirmedProposal, type TidyResult } from "./lib/tidy-requests";
import { grouped } from "./lib/worker-projection";

/**
 * Day's confirmed tidy proposals as Workers holds them (rulings 9, 10 —
 * 2026-09-30): each one names a Worker by its slot, what Day proposes for
 * it, and Day's reason.
 * A pending one stands on the page until Brian confirms or dismisses it; a
 * dismissed one is kept so the same id proposed again is not raised again.
 * Either goes when its Worker no longer stands for that act.
 */

export type ProposalState = "pending" | "dismissed";
export type HeldProposal = { id: string; kind: ConfirmedKind; slot: string; reason: string; state: ProposalState; at: string };
/** What the page draws of a pending proposal. */
export type DaySuggestion = Pick<HeldProposal, "id" | "kind" | "slot" | "reason">;

const FILE = "tidy-proposals.json";
const STATE_ERROR = "Day's tidy proposals are not Workers' private state.";
const SHAPE_ERROR = "Day's tidy proposals are not readable.";
const PROPOSAL_STATES: readonly ProposalState[] = ["pending", "dismissed"];

const isRetainedClone = (worker: WorkerSummary): boolean =>
	worker.cloneInUse !== true && ((worker.state === "archived" && worker.cloneRetention !== undefined) || (worker.state === "departed" && worker.workspace?.mode === "isolated"));

const hasOwnCheckout = (worker: WorkerSummary): boolean => worker.workspace !== undefined && worker.workspace.mode !== "foreign";

/** Whether a Worker is still one the act can be done to: a live frontline session in a workspace Tend keeps to start afresh, a live Worker to archive, a retained clone to delete. */
const STANDS_FOR: Record<ConfirmedKind, (worker: WorkerSummary) => boolean> = {
	fresh: (worker) => grouped(worker.state) && worker.sessionId !== null && worker.role === "frontline" && hasOwnCheckout(worker),
	archive: (worker) => grouped(worker.state),
	deleteClone: isRetainedClone,
};

/** Why a proposal naming a Worker that does not stand for its act is refused. */
const DOES_NOT_STAND: Record<ConfirmedKind, string> = {
	fresh: "is not a live frontline Worker in a workspace Tend keeps, so there is no session to start afresh.",
	archive: "is not a live Worker to archive.",
	deleteClone: "has no retained clone to delete.",
};

const namedBy = (workers: readonly WorkerSummary[], workerId: string): WorkerSummary | undefined =>
	workers.find((worker) => worker.slot === workerId) ?? workers.find((worker) => worker.sessionId === workerId);

const doesStand = (workers: readonly WorkerSummary[]) => (held: HeldProposal): boolean =>
	workers.some((worker) => worker.slot === held.slot && STANDS_FOR[held.kind](worker));

const heldOf = (value: unknown): HeldProposal => {
	if (!isRecord(value) || !exactKeys(value, ["id", "kind", "slot", "reason", "state", "at"]) ||
		!boundedLine(value.id, 128) || !CONFIRMED_KINDS.some((kind) => kind === value.kind) || !boundedLine(value.slot, 200) ||
		!boundedLine(value.reason, REASON_AT_MOST) || !PROPOSAL_STATES.some((state) => state === value.state) || !isTimestamp(value.at)) throw new Error(SHAPE_ERROR);
	return { id: value.id, kind: value.kind as ConfirmedKind, slot: value.slot, reason: value.reason, state: value.state as ProposalState, at: value.at };
};

export type TidyStore = ReturnType<typeof createTidyStore>;

/** The proposals, in their own private list beside the roster; every write lands whole. */
export const createTidyStore = ({ namespace, environment = process.env }: { namespace: string; environment?: Readonly<Record<string, string | undefined>> }) => {
	const list = privateListOf<HeldProposal>({
		root: stateRoot(environment, namespace),
		name: FILE,
		key: "proposals",
		decode: listShapeOf("proposals", heldOf, (held) => held.id, SHAPE_ERROR),
		item: heldOf,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
	});
	const pendingOf = async (id: string): Promise<HeldProposal> => {
		const held = (await list.read()).find((candidate) => candidate.id === id && candidate.state === "pending");
		if (held === undefined) throw new Error("That proposal of Day's is no longer on the page.");
		return held;
	};
	return {
		/** One confirmed proposal over the Workers standing now: raised as a row, or already standing as one; refused when Brian dismissed that id, or its Worker does not stand for the act. */
		record: (proposal: ConfirmedProposal, workers: readonly WorkerSummary[], at: string): Promise<TidyResult> =>
			list.mutate((items): { items: HeldProposal[]; result: TidyResult } => {
				const standing = items.filter(doesStand(workers));
				const held = standing.find((candidate) => candidate.id === proposal.id);
				const worker = namedBy(workers, proposal.workerId);
				const pending = { id: proposal.id, state: "pending" } as const;
				const refused = (reason: string) => ({ items: standing, result: { id: proposal.id, state: "refused", reason } as const });
				if (held?.state === "dismissed") return refused("Brian dismissed this proposal.");
				if (held !== undefined) return { items: standing, result: pending };
				if (worker === undefined) return refused(`No Worker here answers to ${proposal.workerId}.`);
				if (!STANDS_FOR[proposal.kind](worker)) return refused(`${proposal.workerId} ${DOES_NOT_STAND[proposal.kind]}`);
				const raised: HeldProposal = { id: proposal.id, kind: proposal.kind, slot: worker.slot, reason: proposal.reason, state: "pending", at };
				return { items: [...standing, raised], result: pending };
			}),
		/** Every proposal held, pending and dismissed. */
		held: (): Promise<HeldProposal[]> => list.read(),
		/** The pending proposals whose Worker still stands for their act, oldest first — what the page draws. */
		suggestions: async (workers: readonly WorkerSummary[]): Promise<DaySuggestion[]> =>
			(await list.read())
				.filter((held) => held.state === "pending" && doesStand(workers)(held))
				.map(({ id, kind, slot, reason }) => ({ id, kind, slot, reason })),
		/** Forget every proposal whose Worker no longer stands for its act. Written only when it would change. */
		sweep: (workers: readonly WorkerSummary[]): Promise<void> =>
			list.mutate((items) => ({ items: items.filter(doesStand(workers)), result: undefined })),
		/** The pending proposal Brian pressed; refused once it has left the page. */
		pending: pendingOf,
		/** A confirmed proposal's act is done: it leaves the record. */
		settle: (id: string): Promise<void> => list.mutate((items) => ({ items: items.filter((held) => held.id !== id), result: undefined })),
		/** Brian said no: the proposal leaves the page and its id is not raised again. */
		dismiss: async (id: string): Promise<void> => {
			await pendingOf(id);
			await list.mutate((items) => ({ items: items.map((held): HeldProposal => (held.id === id ? { ...held, state: "dismissed" } : held)), result: undefined }));
		},
	};
};
