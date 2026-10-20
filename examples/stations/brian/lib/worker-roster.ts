import { keepAll, listShapeOf, privateListOf, type PrivateList } from "./private-list";
import { appendPrivateLines, ensurePrivateDirectory, stateRoot } from "./private-state";
import type { ManagedRepositories } from "./managed-repositories";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import { exactEntry, exactIntent, ROSTER_SHAPE_ERROR } from "./roster-shape";


export interface WorkerRoster {
	entries(): Promise<RosterEntry[]>;
	mutate<T>(change: (entries: RosterEntry[]) => { entries: RosterEntry[]; result: T }): Promise<T>;
	patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void>;
}

export interface CleanupQueue {
	intents(): Promise<CleanupIntent[]>;
	mutate<T>(
		change: (intents: CleanupIntent[]) => { intents: CleanupIntent[]; result: T },
	): Promise<T>;
}

const STATE_ERROR = "The Workers roster is not private owned state.";
const ROSTER_FILE = "roster.json";
const archiveNameOf = (name: string): string => name.replace(/\.json$/, ".archived.jsonl");
const CLEANUP_FILE = "cleanup.json";
export const MAX_ARCHIVED_RECORDS = 200;

export { slotFromDisplayName, workerIdentity } from "./worker-identity";
export { isRetired } from "./roster-entry";
export type {
	CleanupIntent,
	Answering,
	Owed,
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

export const defaultRosterRoot = (
	environment: Readonly<Record<string, string | undefined>>,
	namespace = "workers",
): string => stateRoot(environment, namespace);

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
	shrink: (items: T[]) => Promise<T[]>;
	stateError?: string;
	shapeError?: string;
}): PrivateList<T> => privateListOf({ ...list, stateError, shapeError });

const oldArchivedOf = (entries: RosterEntry[], awaitingCleanup: ReadonlySet<string>): RosterEntry[] => {
	const isKept = (entry: RosterEntry): boolean =>
		entry.archived !== true || entry.cloneRetention !== undefined || awaitingCleanup.has(entry.slot);
	const archived = entries.filter((entry) => !isKept(entry));
	return archived.slice(0, Math.max(0, archived.length - MAX_ARCHIVED_RECORDS));
};

export const createRosterFile = ({
	root,
	name,
	catalog,
}: {
	root: string;
	name: string;
	catalog: ManagedRepositories;
}): WorkerRoster => {
	const cleanup = createCleanupQueue({ root });
	const list = createPrivateList({
		root,
		name,
		key: "entries",
		decode: exactRoster(catalog),
		item: (value) => exactEntry(value, catalog),
		shrink: async (entries) => {
			const old = oldArchivedOf(entries, new Set((await cleanup.intents()).map((intent) => intent.slot)));
			if (old.length === 0) return entries;
			await appendPrivateLines(await ensurePrivateDirectory(root, STATE_ERROR), archiveNameOf(name), old, STATE_ERROR);
			const dropped = new Set(old.map((entry) => entry.slot));
			return entries.filter((entry) => !dropped.has(entry.slot));
		},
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

export const createWorkerRoster = ({ root, catalog }: { root: string; catalog: ManagedRepositories }): WorkerRoster =>
	createRosterFile({ root, name: ROSTER_FILE, catalog });

export const createCleanupQueue = ({ root }: { root: string }): CleanupQueue => {
	const list = createPrivateList({
		root,
		name: CLEANUP_FILE,
		key: "intents",
		decode: exactCleanup,
		item: exactIntent,
		shrink: keepAll,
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
