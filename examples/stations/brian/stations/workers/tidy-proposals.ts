import type { WorkerSummary } from "./lib/worker-projection";
import { boundedLine, exactKeys, isRecord, isTimestamp } from "./lib/decode";
import { listShapeOf, privateListOf } from "./lib/private-list";
import { stateRoot } from "./lib/private-state";
import { REASON_AT_MOST, TIDY_KINDS, type Tidy, type TidyKind } from "./lib/tidy-requests";
import { grouped } from "./lib/worker-projection";

/**
 * Day's tidy proposals as Workers holds them (Q9, 2026-09-30): each one
 * names a Worker by its slot, what Day proposes for it, and Day's reason.
 * A pending one stands on the page until Brian confirms or dismisses it; a
 * dismissed one is kept so the same id proposed again is not raised again.
 * Either goes when its Worker no longer stands for that act.
 */

export type ProposalState = "pending" | "dismissed";
export type HeldProposal = { id: string; kind: TidyKind; slot: string; reason: string; state: ProposalState; at: string };
/** What the page draws of a pending proposal. */
export type DaySuggestion = Pick<HeldProposal, "id" | "kind" | "slot" | "reason">;

const FILE = "tidy-proposals.json";
const STATE_ERROR = "Day's tidy proposals are not Workers' private state.";
const SHAPE_ERROR = "Day's tidy proposals are not readable.";
const PROPOSAL_STATES: readonly ProposalState[] = ["pending", "dismissed"];

const isRetainedClone = (worker: WorkerSummary): boolean =>
	worker.cloneInUse !== true && ((worker.state === "archived" && worker.cloneRetention !== undefined) || (worker.state === "departed" && worker.workspace?.mode === "isolated"));

/** Whether a Worker is still one the act can be done to: a live session to stop, a live Worker to archive, a retained clone to delete. */
const STANDS_FOR: Record<TidyKind, (worker: WorkerSummary) => boolean> = {
	stop: (worker) => grouped(worker.state) && worker.sessionId !== null,
	archive: (worker) => grouped(worker.state),
	deleteClone: isRetainedClone,
};

const namedBy = (workers: readonly WorkerSummary[], workerId: string): WorkerSummary | undefined =>
	workers.find((worker) => worker.slot === workerId) ?? workers.find((worker) => worker.sessionId === workerId);

const doesStand = (workers: readonly WorkerSummary[]) => (held: HeldProposal): boolean =>
	workers.some((worker) => worker.slot === held.slot && STANDS_FOR[held.kind](worker));

const heldOf = (value: unknown): HeldProposal => {
	if (!isRecord(value) || !exactKeys(value, ["id", "kind", "slot", "reason", "state", "at"]) ||
		!boundedLine(value.id, 128) || !TIDY_KINDS.some((kind) => kind === value.kind) || !boundedLine(value.slot, 200) ||
		!boundedLine(value.reason, REASON_AT_MOST) || !PROPOSAL_STATES.some((state) => state === value.state) || !isTimestamp(value.at)) throw new Error(SHAPE_ERROR);
	return { id: value.id, kind: value.kind as TidyKind, slot: value.slot, reason: value.reason, state: value.state as ProposalState, at: value.at };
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
		/** A tidy's proposals over the Workers standing now: one naming no Worker that stands for its act is not raised, an id already held is not raised twice. Answers how many of them stand pending. */
		record: (tidy: Tidy, workers: readonly WorkerSummary[], at: string): Promise<number> =>
			list.mutate((items) => {
				const standing = items.filter(doesStand(workers));
				const known = new Set(standing.map((held) => held.id));
				const fresh = tidy.proposals.flatMap((proposal): HeldProposal[] => {
					const worker = namedBy(workers, proposal.workerId);
					if (known.has(proposal.id) || worker === undefined || !STANDS_FOR[proposal.kind](worker)) return [];
					return [{ id: proposal.id, kind: proposal.kind, slot: worker.slot, reason: proposal.reason, state: "pending", at }];
				});
				const next = [...standing, ...fresh];
				const isPending = (id: string) => next.some((held) => held.id === id && held.state === "pending");
				return { items: next, result: tidy.proposals.filter((proposal) => isPending(proposal.id)).length };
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
