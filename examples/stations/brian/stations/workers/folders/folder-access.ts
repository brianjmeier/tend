
export type FilingCaller = { readonly kind: "user" } | { readonly kind: "agent"; readonly sessionId: string };

export type FilingWorker = {
	readonly slot: string;
	readonly sessionId: string | null;
	readonly supervisor: string | null;
	readonly goal?: string;
};

export type StewardRule = (worker: FilingWorker) => boolean;

export type FilingVerdict = { readonly ok: true } | { readonly ok: false; readonly because: string };

const NO_STEWARD: StewardRule = () => false;

const named = (worker: FilingWorker | undefined, slot: string): string =>
	worker?.goal === undefined || worker.goal.trim().length === 0 ? slot : worker.goal.split("\n")[0]!.trim();

export const workerOfCaller = (
	caller: FilingCaller,
	workers: readonly FilingWorker[],
): FilingWorker | undefined =>
	caller.kind === "user"
		? undefined
		: workers.find((worker) => worker.sessionId === caller.sessionId);

export const delegatedBy = (
	workers: readonly FilingWorker[],
	slot: string,
	ancestor: string,
): boolean => {
	const bySlot = new Map(workers.map((worker) => [worker.slot, worker]));
	const seen = new Set<string>([slot]);
	let above = bySlot.get(slot)?.supervisor ?? null;
	while (above !== null) {
		if (above === ancestor) return true;
		if (seen.has(above)) return false;
		seen.add(above);
		above = bySlot.get(above)?.supervisor ?? null;
	}
	return false;
};

export const mayFile = ({
	caller,
	slot,
	workers,
	steward = NO_STEWARD,
}: {
	readonly caller: FilingCaller;
	readonly slot: string;
	readonly workers: readonly FilingWorker[];
	readonly steward?: StewardRule;
}): FilingVerdict => {
	if (caller.kind === "user") return { ok: true };
	const mine = workerOfCaller(caller, workers);
	if (mine === undefined) {
		return { ok: false, because: "Only a Worker of this station can file one." };
	}
	if (steward(mine)) return { ok: true };
	if (mine.slot === slot) return { ok: true };
	if (delegatedBy(workers, slot, mine.slot)) return { ok: true };
	const target = workers.find((worker) => worker.slot === slot);
	return {
		ok: false,
		because: `A Worker files itself and the Workers it delegated — ${named(target, slot)} is neither.`,
	};
};

export const mayShape = ({
	caller,
	workers,
	steward = NO_STEWARD,
}: {
	readonly caller: FilingCaller;
	readonly workers: readonly FilingWorker[];
	readonly steward?: StewardRule;
}): FilingVerdict => {
	if (caller.kind === "user") return { ok: true };
	const mine = workerOfCaller(caller, workers);
	if (mine !== undefined && steward(mine)) return { ok: true };
	return {
		ok: false,
		because: "The folders themselves are the person's — file your own Workers, and ask for a folder you need.",
	};
};

export const refuse = (verdict: FilingVerdict): void => {
	if (!verdict.ok) throw new Error(verdict.because);
};
