import { keepAll, listShapeOf, privateListOf, privateListReaderOf, shelveNothing, type PrivateList } from "./private-list";
import { appendPrivateLines, ensurePrivateDirectory, stateRoot } from "./private-state";
import { readPrivateText } from "./private-text";
import { join } from "node:path";
import type { ManagedRepositories } from "./managed-repositories";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import { exactEntry, exactIntent, foreignEntry, ROSTER_SHAPE_ERROR } from "./roster-shape";
import { archivedEntryIn, archivedGoalIn, compactRoster, stampNewlyArchived } from "./roster-compaction";


export interface WorkerRoster {
	entries(): Promise<RosterEntry[]>;
	mutate<T>(change: (entries: RosterEntry[]) => { entries: RosterEntry[]; result: T }): Promise<T>;
	patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void>;
	archivedGoalOf(slot: string): Promise<string | undefined>;
	archivedOf(id: string): Promise<RosterEntry | undefined>;
}

export type ForeignRoster = Pick<WorkerRoster, "entries">;

export type RosterUpkeep = { now: () => number; warn: (line: string) => void };

export const rosterUpkeepOf = (now: () => number, station: string): RosterUpkeep => ({ now, warn: (line) => console.warn(`[${station}] ${line}`) });

export interface CleanupQueue {
	intents(): Promise<CleanupIntent[]>;
	mutate<T>(
		change: (intents: CleanupIntent[]) => { intents: CleanupIntent[]; result: T },
	): Promise<T>;
}

const ROSTER_FILE = "roster.json";
const CLEANUP_FILE = "cleanup.json";
export { ARCHIVED_GOAL_BOUND } from "./roster-compaction";
const MAX_ARCHIVE_BYTES = 256 * 1_024 * 1_024;
const archiveNameOf = (name: string): string => name.replace(/\.json$/, ".archived.jsonl");
const stateErrorOf = (root: string): string => `The roster at ${root} is not private owned state.`;

export { slotFromDisplayName, workerIdentity } from "./worker-identity";
export { isRetired } from "./roster-entry";
export type {
	CleanupIntent,
	Answering,
	BatchTicket,
	FellBack,
	Owed,
	RosterEntry,
	WorkerLaunch,
	WorkerLaunchLink,
	WorkerLaunchRef,
	WorkerLaunchWorkflow,
	WorkerLaunchWorkspace,
	WorkerOrigin,
	WorkerBatch,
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
	shapeError = ROSTER_SHAPE_ERROR,
	...list
}: {
	root: string;
	name: string;
	key: string;
	decode: (value: unknown) => T[];
	item: (value: unknown) => T;
	shrink: (items: T[]) => { items: T[]; shelved: unknown[] };
	shelve: (records: unknown[]) => Promise<void>;
	stateError: string;
	shapeError?: string;
	warn: (line: string) => void;
}): PrivateList<T> => privateListOf({ ...list, shapeError });

export const createRosterFile = ({
	root,
	name,
	catalog,
	upkeep,
}: {
	root: string;
	name: string;
	catalog: ManagedRepositories;
	upkeep: RosterUpkeep;
}): WorkerRoster => {
	const stateError = stateErrorOf(root);
	const archive = archiveNameOf(name);
	const list = createPrivateList({
		root,
		name,
		key: "entries",
		decode: exactRoster(catalog),
		item: (value) => exactEntry(value, catalog),
		shrink: (entries) => compactRoster(entries, upkeep.now()),
		shelve: async (records) => {
			if (records.length > 0) await appendPrivateLines(await ensurePrivateDirectory(root, stateError), archive, records, stateError);
		},
		stateError,
		warn: upkeep.warn,
	});
	const mutate: WorkerRoster["mutate"] = (change) =>
		list.mutate((entries) => {
			const { entries: next, result } = change(entries);
			return { items: stampNewlyArchived(entries, next, upkeep.now()), result };
		});
	const archiveText = (): Promise<string> => readPrivateText(join(root, archive), { maxBytes: MAX_ARCHIVE_BYTES, stateError });
	return {
		entries: list.read,
		mutate,
		patch: (slot, change) =>
			mutate((entries) => ({
				entries: entries.map((entry) => (entry.slot === slot ? change(entry) : entry)),
				result: undefined,
			})),
		archivedGoalOf: async (slot) => archivedGoalIn(await archiveText(), slot),
		archivedOf: async (id) => {
			const found = archivedEntryIn(await archiveText(), id);
			return found === undefined ? undefined : exactEntry(found, catalog);
		},
	};
};

export const createWorkerRoster = ({ root, catalog, upkeep }: { root: string; catalog: ManagedRepositories; upkeep: RosterUpkeep }): WorkerRoster =>
	createRosterFile({ root, name: ROSTER_FILE, catalog, upkeep });

export const createForeignRoster = ({ root, catalog, warn }: { root: string; catalog: ManagedRepositories; warn: (line: string) => void }): ForeignRoster => {
	const list = privateListReaderOf({
		root,
		name: ROSTER_FILE,
		decode: listShapeOf("entries", (value) => foreignEntry(value, catalog, warn), (entry) => entry.slot, ROSTER_SHAPE_ERROR),
		stateError: stateErrorOf(root),
		shapeError: ROSTER_SHAPE_ERROR,
	});
	return { entries: list.read };
};

export const createCleanupQueue = ({ root, warn }: { root: string; warn: (line: string) => void }): CleanupQueue => {
	const list = createPrivateList({
		root,
		name: CLEANUP_FILE,
		key: "intents",
		decode: exactCleanup,
		item: exactIntent,
		shrink: keepAll,
		shelve: shelveNothing,
		stateError: stateErrorOf(root),
		warn,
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
