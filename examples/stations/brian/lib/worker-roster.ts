import { keepAll, listShapeOf, privateListOf, shelveNothing, type PrivateList } from "./private-list";
import { appendPrivateLines, ensurePrivateDirectory, stateRoot } from "./private-state";
import { readPrivateText } from "./private-text";
import { join } from "node:path";
import type { ManagedRepositories } from "./managed-repositories";
import type { CleanupIntent, RosterEntry } from "./roster-entry";
import { exactEntry, exactIntent, ROSTER_SHAPE_ERROR } from "./roster-shape";


export interface WorkerRoster {
	entries(): Promise<RosterEntry[]>;
	mutate<T>(change: (entries: RosterEntry[]) => { entries: RosterEntry[]; result: T }): Promise<T>;
	patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void>;
	archivedGoalOf(slot: string): Promise<string | undefined>;
}

export interface CleanupQueue {
	intents(): Promise<CleanupIntent[]>;
	mutate<T>(
		change: (intents: CleanupIntent[]) => { intents: CleanupIntent[]; result: T },
	): Promise<T>;
}

const ROSTER_FILE = "roster.json";
const CLEANUP_FILE = "cleanup.json";
export const ARCHIVED_GOAL_BOUND = 280;
const MAX_ARCHIVE_BYTES = 256 * 1_024 * 1_024;
const archiveNameOf = (name: string): string => name.replace(/\.json$/, ".archived.jsonl");
const stateErrorOf = (root: string): string => `The roster at ${root} is not private owned state.`;

export { slotFromDisplayName, workerIdentity } from "./worker-identity";
export { isRetired } from "./roster-entry";
export type {
	CleanupIntent,
	Answering,
	FellBack,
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
}): PrivateList<T> => privateListOf({ ...list, shapeError });

const firstLineWithin = (goal: string): string => {
	const line = goal.split("\n").find((each) => each.trim() !== "") ?? goal.trim();
	return line.length <= ARCHIVED_GOAL_BOUND ? line : `${line.slice(0, ARCHIVED_GOAL_BOUND - 1)}…`;
};

const withTrimmedGoals = (entries: RosterEntry[]): { items: RosterEntry[]; shelved: unknown[] } => {
	const isCut = (entry: RosterEntry): boolean => entry.archived === true && entry.goal.length > ARCHIVED_GOAL_BOUND;
	return {
		items: entries.map((entry) => (isCut(entry) ? { ...entry, goal: firstLineWithin(entry.goal) } : entry)),
		shelved: entries.filter(isCut).map((entry) => ({ slot: entry.slot, sessionId: entry.sessionId ?? null, goal: entry.goal })),
	};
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
	const stateError = stateErrorOf(root);
	const archive = archiveNameOf(name);
	const list = createPrivateList({
		root,
		name,
		key: "entries",
		decode: exactRoster(catalog),
		item: (value) => exactEntry(value, catalog),
		shrink: withTrimmedGoals,
		shelve: async (records) => {
			if (records.length > 0) await appendPrivateLines(await ensurePrivateDirectory(root, stateError), archive, records, stateError);
		},
		stateError,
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
		archivedGoalOf: async (slot) => {
			const text = await readPrivateText(join(root, archive), { maxBytes: MAX_ARCHIVE_BYTES, stateError });
			const goals = text.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as { slot: string; goal: string });
			return goals.filter((record) => record.slot === slot).at(-1)?.goal;
		},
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
		shelve: shelveNothing,
		stateError: stateErrorOf(root),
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
