import { listShapeOf, privateListOf, type PrivateList } from "./private-list";
import { stateRoot } from "./private-state";
import type { ManagedRepositories } from "./managed-repositories";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import { exactEntry, exactIntent, ROSTER_SHAPE_ERROR } from "./roster-shape";

/**
 * The Workers roster: private, atomic, validated userland state.
 *
 * It is the durable replacement for the old in-memory live-worker counter.
 * Delegation writes an intent here before it spawns anything, so a crash
 * between intent and spawn reconciles instead of double-spawning, and every
 * live count is derived from this file joined with the station's sessions.
 *
 * What a line says is roster-entry.ts, what the file must say to be read is
 * roster-shape.ts, and the atomic private file is private-list.ts; this is
 * the store and the surface every importer reads.
 */

export interface WorkerRoster {
	entries(): Promise<RosterEntry[]>;
	/**
	 * Read the file, apply one change, and publish the result atomically.
	 * Mutations are serialized in this process; every one of them re-reads
	 * the durable file first, so a restart or another writer is never lost.
	 */
	mutate<T>(change: (entries: RosterEntry[]) => { entries: RosterEntry[]; result: T }): Promise<T>;
	/** Rewrite one slot's entry in place — the mutation almost every caller
	 *  makes. An unknown slot changes nothing. */
	patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void>;
}

/** The cleanup queue: the roster's atomic discipline, one file over. */
export interface CleanupQueue {
	intents(): Promise<CleanupIntent[]>;
	mutate<T>(
		change: (intents: CleanupIntent[]) => { intents: CleanupIntent[]; result: T },
	): Promise<T>;
}

const STATE_ERROR = "The Workers roster is not private owned state.";
const ROSTER_FILE = "roster.json";
const CLEANUP_FILE = "cleanup.json";

/* The join key lives in its own node-free module so a view-model can read it
   without pulling the roster's file system in (view bundles forbid `node:`). */
export { slotFromDisplayName, workerIdentity } from "./worker-identity";
/* The shapes are node-free too (roster-entry.ts); the store keeps the file. */
export { isRetired } from "./roster-entry";
export type {
	CleanupIntent,
	RosterEntry,
	WorkerLaunch,
	WorkerLaunchLink,
	WorkerLaunchRef,
	WorkerLaunchWorkflow,
	WorkerLaunchWorkspace,
	WorkerOrigin,
	WorkerRole,
	WorkerWorkspace,
} from "./roster-entry";
export type { PrivateList } from "./private-list";

const exactRoster = (catalog: ManagedRepositories) =>
	listShapeOf("entries", (value) => exactEntry(value, catalog), (entry) => entry.slot, ROSTER_SHAPE_ERROR);
const exactCleanup = listShapeOf("intents", exactIntent, (intent) => intent.slot, ROSTER_SHAPE_ERROR);

/** The state root one delegation namespace owns. The Workers station keeps
 *  the historical `workers` name; another station delegating with this same
 *  machinery names its own, so two rosters never read each other's trees. */
export const defaultRosterRoot = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
	namespace = "workers",
): string => stateRoot(environment, namespace);

/** A private list in the roster's words unless the store has its own. */
export const createPrivateList = <T>({
	stateError = STATE_ERROR,
	shapeError = ROSTER_SHAPE_ERROR,
	...list
}: {
	root: string;
	name: string;
	key: string;
	decode: (value: unknown) => T[];
	item: (value: unknown) => T;
	stateError?: string;
	shapeError?: string;
}): PrivateList<T> => privateListOf({ ...list, stateError, shapeError });

export const createWorkerRoster = ({
	root = defaultRosterRoot(),
	catalog,
}: {
	root?: string;
	catalog: ManagedRepositories;
}): WorkerRoster => {
	const list = createPrivateList({
		root,
		name: ROSTER_FILE,
		key: "entries",
		decode: exactRoster(catalog),
		item: (value) => exactEntry(value, catalog),
	});
	const mutate: WorkerRoster["mutate"] = (change) =>
		list.mutate((entries) => {
			const { entries: next, result } = change(entries);
			return { items: next, result };
		});
	return {
		entries: list.read,
		mutate,
		patch: (slot, change) =>
			mutate((entries) => ({
				entries: entries.map((entry) => (entry.slot === slot ? change(entry) : entry)),
				result: undefined,
			})),
	};
};

export const createCleanupQueue = ({
	root = defaultRosterRoot(),
}: { root?: string } = {}): CleanupQueue => {
	const list = createPrivateList({
		root,
		name: CLEANUP_FILE,
		key: "intents",
		decode: exactCleanup,
		item: exactIntent,
	});
	return {
		intents: list.read,
		mutate: (change) =>
			list.mutate((intents) => {
				const { intents: next, result } = change(intents);
				return { items: next, result };
			}),
	};
};
