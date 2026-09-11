import { basename, dirname } from "node:path";
import { deterministicSlot } from "../lib/managed-workspaces";

/**
 * What `cleanupFinishedPrs` cleans is its inventory (`board.workspaces`), and
 * the inventory only knew what a lane, a hand, a clone record or a
 * conversation told it. A PR whose lane was forgotten and whose conversation
 * was replaced before the inventory existed left its sessions on the roster
 * and its clone on disk for good: six merged PRs' sessions (3129, 3268, 3307,
 * 3253, 3078, 3293) and 9 GB of prs-fixing across 16 directories the board
 * knew 7 of (devbox, 2026-09-11; audit F1). Reports, answers and ledger rows
 * of merged PRs likewise lived forever in board.json (F2).
 *
 * This module names the rest, purely. The controller adopts the claims into
 * the inventory, and the one cleanup path decides — MERGED/CLOSED on GitHub —
 * and acts: archive and delete the sessions, remove the clone, drop the
 * records. Nothing here touches disk or GitHub, so the live evidence can be
 * dry-run in a test before the action is trusted.
 */

export type WorkspacePool = "fix" | "review";

export type PrWorkspaceClaim = {
	pr: number;
	pool: WorkspacePool;
	slot: string;
	checkout: string;
	sessions: string[];
	/** The earliest delegation the roster remembers for the clone, when any. */
	startedAt?: string;
};

/** The roster facts a claim needs — `WorkerSummary`, narrowed. */
export type RosterWorker = {
	slot: string;
	sessionId: string | null;
	origin: { kind: "user" } | { kind: "session"; sessionId: string } | { kind: "context"; contextId: string; goal: string };
	workspace?: { mode: "shared" | "isolated"; cwd: string } | { mode: "foreign" };
	createdAt?: string;
};

export type ListedClone = { slot: string; checkout: string };

const POOL_OF_NAMESPACE: Readonly<Record<string, WorkspacePool>> = {
	"prs-fixing": "fix",
	"prs-review": "review",
};

/** Every prs lane's origin goal names its PR: "Fix PR #3467 · CI · 1 failing
 *  suite", "PR #3452", "Work with Brian on PR #3402: …", "Babysit PR #3467". */
const PR_IN_GOAL = /PR #(\d+)/;

export const prOfGoal = (goal: string): number | undefined => {
	const match = PR_IN_GOAL.exec(goal);
	if (match === null) return undefined;
	const pr = Number(match[1]);
	return Number.isSafeInteger(pr) && pr > 0 ? pr : undefined;
};

/** `…/<namespace>/workspaces/<slot>/checkout` → its pool and slot. Anything
 *  else — a Workers clone a babysitter borrowed, a foreign cwd — is nobody's
 *  to reclaim here. */
export const managedCheckoutOf = (
	cwd: string,
): { pool: WorkspacePool; slot: string } | undefined => {
	if (basename(cwd) !== "checkout") return undefined;
	const slotDirectory = dirname(cwd);
	const pool = POOL_OF_NAMESPACE[basename(dirname(dirname(slotDirectory)))];
	return pool === undefined ? undefined : { pool, slot: basename(slotDirectory) };
};

/** The clone slot a PR's lane uses in each pool — a pure function of the PR
 *  (`prepareLane`, `prepareSlotWorkspace`), so a directory can be tied back
 *  to a PR the ledger or the fix list still names even when no session did. */
export const workspaceSlotFor = (pool: WorkspacePool, workspaceRepo: string, pr: number): string =>
	deterministicSlot(`tend-prs-${pool === "fix" ? "fixing" : "review"}\n${workspaceRepo}\n${pr}`);

const inventoryKey = (pool: WorkspacePool, slot: string): string => `${pool}:${slot}`;

/**
 * The clones and sessions the inventory does not hold, tied to their PRs:
 * first by the roster (a prs-delegated worker's goal names its PR and its
 * cwd names the clone), then by the deterministic slot of any PR the durable
 * files still name. A directory neither names is reported, never claimed —
 * with no PR there is no MERGED/CLOSED to establish, and a clone is never
 * deleted on a guess.
 */
export const claimOrphanedWorkspaces = (input: {
	/** `${pool}:${slot}` keys the board inventory already holds. */
	inventory: ReadonlySet<string>;
	workers: readonly RosterWorker[];
	listed: Readonly<Record<WorkspacePool, readonly ListedClone[]>>;
	/** PRs the ledger, the fix list, the reports and the conversations name. */
	namedPrs: Iterable<number>;
	workspaceRepo: string;
}): { claims: PrWorkspaceClaim[]; unclaimed: (ListedClone & { pool: WorkspacePool })[] } => {
	const claims = new Map<string, PrWorkspaceClaim>();
	for (const worker of input.workers) {
		if (worker.origin.kind !== "context" || worker.origin.contextId !== "prs") continue;
		const pr = prOfGoal(worker.origin.goal);
		if (pr === undefined || worker.workspace === undefined || worker.workspace.mode === "foreign") continue;
		const managed = managedCheckoutOf(worker.workspace.cwd);
		if (managed === undefined) continue;
		const key = inventoryKey(managed.pool, managed.slot);
		if (input.inventory.has(key)) continue;
		const claim = claims.get(key) ?? {
			pr,
			pool: managed.pool,
			slot: managed.slot,
			checkout: worker.workspace.cwd,
			sessions: [],
		};
		/* Two PRs never share a clone slot; the first roster entry wins and the
		   sessions of both ride along — the clone is one PR's either way. */
		if (worker.sessionId !== null && !claim.sessions.includes(worker.sessionId)) {
			claim.sessions.push(worker.sessionId);
		}
		if (worker.createdAt !== undefined && (claim.startedAt === undefined || worker.createdAt < claim.startedAt)) {
			claim.startedAt = worker.createdAt;
		}
		claims.set(key, claim);
	}
	const prBySlot = new Map<string, number>();
	for (const pr of input.namedPrs) {
		for (const pool of ["fix", "review"] as const) {
			prBySlot.set(inventoryKey(pool, workspaceSlotFor(pool, input.workspaceRepo, pr)), pr);
		}
	}
	const unclaimed: (ListedClone & { pool: WorkspacePool })[] = [];
	for (const pool of ["fix", "review"] as const) {
		for (const clone of input.listed[pool]) {
			const key = inventoryKey(pool, clone.slot);
			if (input.inventory.has(key) || claims.has(key)) continue;
			const pr = prBySlot.get(key);
			if (pr === undefined) {
				unclaimed.push({ ...clone, pool });
				continue;
			}
			claims.set(key, { pr, pool, slot: clone.slot, checkout: clone.checkout, sessions: [] });
		}
	}
	return {
		claims: [...claims.values()].sort((left, right) => left.pr - right.pr || left.slot.localeCompare(right.slot)),
		unclaimed,
	};
};

/** How long a finished PR's report, answers and ledger row outlive it. The
 *  merge-time cleanup drops the report Brian saw leave the board with its
 *  PR; records of PRs that finished before the inventory existed wait this
 *  long past their own last transition, so nothing he may still be reading
 *  vanishes the hour it is noticed. */
export const FINISHED_RECORD_GRACE_MS = 7 * 24 * 60 * 60_000;

/**
 * The PRs whose every record is past the grace and whose PR is confirmed
 * finished — MERGED or CLOSED by a direct read, never by mere absence from
 * the market search, whose membership can lag.
 */
export const finishedRecordPrs = (input: {
	records: readonly { pr: number; at: string }[];
	finished: (pr: number) => boolean;
	now: number;
	graceMs?: number;
}): number[] => {
	const grace = input.graceMs ?? FINISHED_RECORD_GRACE_MS;
	const newest = new Map<number, number>();
	for (const record of input.records) {
		const at = Date.parse(record.at);
		const stamp = Number.isNaN(at) ? 0 : at;
		newest.set(record.pr, Math.max(newest.get(record.pr) ?? 0, stamp));
	}
	return [...newest.entries()]
		.filter(([pr, at]) => input.now - at >= grace && input.finished(pr))
		.map(([pr]) => pr)
		.sort((left, right) => left - right);
};
