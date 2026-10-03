import type { WorkerSummary } from "./lib/worker-projection";
import { boundedLine, exactKeys, isRecord, isTimestamp } from "./lib/decode";
import { listShapeOf, privateListOf } from "./lib/private-list";
import { stateRoot } from "./lib/private-state";
import { isConfirmedKind, REASON_AT_MOST, type ConfirmedKind, type ConfirmedProposal, type TidyResult } from "./lib/tidy-requests";
import { grouped } from "./lib/worker-projection";


export type ProposalState = "pending" | "dismissed";
export type HeldProposal = { id: string; kind: ConfirmedKind; slot: string; reason: string; state: ProposalState; at: string };
export type DaySuggestion = Pick<HeldProposal, "id" | "kind" | "slot" | "reason">;

const FILE = "tidy-proposals.json";
const STATE_ERROR = "Day's tidy proposals are not Workers' private state.";
const SHAPE_ERROR = "Day's tidy proposals are not readable.";
const PROPOSAL_STATES: readonly ProposalState[] = ["pending", "dismissed"];

const hasOwnCheckout = (worker: WorkerSummary): boolean => worker.workspace !== undefined && worker.workspace.mode !== "foreign";

const STANDS_FOR: Record<ConfirmedKind, (worker: WorkerSummary) => boolean> = {
	fresh: (worker) => grouped(worker.state) && worker.sessionId !== null && worker.role === "frontline" && hasOwnCheckout(worker),
	archive: (worker) => grouped(worker.state),
	delete: (worker) => worker.state === "archived" && worker.sessionId !== null,
};

const DOES_NOT_STAND: Record<ConfirmedKind, string> = {
	fresh: "is not a live frontline Worker in a workspace Tend keeps, so there is no session to start afresh.",
	archive: "is not a live Worker to archive.",
	delete: "is not an archived Worker to delete.",
};

const namedBy = (workers: readonly WorkerSummary[], workerId: string): WorkerSummary | undefined =>
	workers.find((worker) => worker.slot === workerId) ?? workers.find((worker) => worker.sessionId === workerId);

const doesStand = (workers: readonly WorkerSummary[]) => (held: HeldProposal): boolean =>
	workers.some((worker) => worker.slot === held.slot && STANDS_FOR[held.kind](worker));

const heldOf = (value: unknown): HeldProposal => {
	if (!isRecord(value) || !exactKeys(value, ["id", "kind", "slot", "reason", "state", "at"]) ||
		!boundedLine(value.id, 128) || !isConfirmedKind(value.kind) || !boundedLine(value.slot, 200) ||
		!boundedLine(value.reason, REASON_AT_MOST) || !PROPOSAL_STATES.some((state) => state === value.state) || !isTimestamp(value.at)) throw new Error(SHAPE_ERROR);
	return { id: value.id, kind: value.kind, slot: value.slot, reason: value.reason, state: value.state as ProposalState, at: value.at };
};

export type TidyStore = ReturnType<typeof createTidyStore>;

export const createTidyStore = ({ namespace, environment }: { namespace: string; environment: Readonly<Record<string, string | undefined>> }) => {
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
		held: (): Promise<HeldProposal[]> => list.read(),
		suggestions: async (workers: readonly WorkerSummary[]): Promise<DaySuggestion[]> =>
			(await list.read())
				.filter((held) => held.state === "pending" && doesStand(workers)(held))
				.map(({ id, kind, slot, reason }) => ({ id, kind, slot, reason })),
		sweep: (workers: readonly WorkerSummary[]): Promise<void> =>
			list.mutate((items) => ({ items: items.filter(doesStand(workers)), result: undefined })),
		pending: pendingOf,
		settle: (id: string): Promise<void> => list.mutate((items) => ({ items: items.filter((held) => held.id !== id), result: undefined })),
		dismiss: async (id: string): Promise<void> => {
			await pendingOf(id);
			await list.mutate((items) => ({ items: items.map((held): HeldProposal => (held.id === id ? { ...held, state: "dismissed" } : held)), result: undefined }));
		},
	};
};
