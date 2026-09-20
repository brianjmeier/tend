/**
 * Who may file what (folders, decided): the person files anyone, a Worker
 * files ITSELF and the Workers it delegated — to any depth — and a context
 * may name a steward that files anyone.
 *
 * Agents are encouraged to keep house here, so the rule has to be exact and
 * its refusal has to be speakable. The caller is the credential's, resolved
 * by the action from `ctx.caller`; nothing in this module reads input.
 */

export type FilingCaller = { readonly kind: "user" } | { readonly kind: "agent"; readonly sessionId: string };

/** What the rule reads off the roster: a Worker's slot, its session, and the
 *  Worker that delegated it. */
export type FilingWorker = {
	readonly slot: string;
	readonly sessionId: string | null;
	readonly supervisor: string | null;
	readonly goal?: string;
};

/** A Worker the context itself trusts to file anyone — written as a
 *  predicate in the context's own source, never a role Tend knows. */
export type StewardRule = (worker: FilingWorker) => boolean;

export type FilingVerdict = { readonly ok: true } | { readonly ok: false; readonly because: string };

const NO_STEWARD: StewardRule = () => false;

const named = (worker: FilingWorker | undefined, slot: string): string =>
	worker?.goal === undefined || worker.goal.trim().length === 0 ? slot : worker.goal.split("\n")[0]!.trim();

/** The Worker a caller IS, when the caller is an agent of this context. */
export const workerOfCaller = (
	caller: FilingCaller,
	workers: readonly FilingWorker[],
): FilingWorker | undefined =>
	caller.kind === "user"
		? undefined
		: workers.find((worker) => worker.sessionId === caller.sessionId);

/** Whether `slot` sits under `ancestor` — the supervisor chain, to any
 *  depth, with the cycle guard the roster's own nesting keeps. */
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

/** May this hand file that Worker? */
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
		return { ok: false, because: "Only a Worker of this context can file one." };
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

/** May this hand change the shelf itself — rename, remove, reorder, sort? */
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

/** The refusal, thrown where an action wants one. */
export const refuse = (verdict: FilingVerdict): void => {
	if (!verdict.ok) throw new Error(verdict.because);
};
