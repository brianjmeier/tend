
import { realpath, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { DatabaseAdapter } from "./database-adapters";
import { planDatabaseConfig, readOrMissing, restoreDatabaseConfig, writeDatabaseConfig, type CloneBaseline } from "./database-config";
import { isRecord } from "./decode";
import { storedConnectOf, type Configured, type DatabaseConnect, type LeaseMode } from "./pantry-protocol";
import { keepAll, shelveNothing, listShapeOf } from "./private-list";
import { createPrivateList, defaultRosterRoot } from "./worker-roster";
import { recordWritten } from "./workspace-metadata";
import type { WorkflowProfile } from "./workflow-profile";

export type CloneHolder = { sessionId: string; lease: string };

export type CloneRecord = CloneBaseline & {
	holder: string;
	lease: string;
	holders: readonly CloneHolder[];
	mode: LeaseMode | null;
	connect: DatabaseConnect | null;
	isLeased: boolean;
	configuredAt: number;
	configurationToken: string | null;
	failures: number;
	failure?: string;
};

export type DatabaseWritesReader = {
	list(): Promise<CloneRecord[]>;
	serial<T>(operation: () => Promise<T>): Promise<T>;
};

export type DatabaseWritesStore = DatabaseWritesReader & {
	of(clone: string): Promise<CloneRecord | undefined>;
	put(record: CloneRecord): Promise<void>;
	drop(clone: string): Promise<void>;
};

const STATE_ERROR = "Workers' record of Pantry's writes is not private owned state.";
const SHAPE_ERROR = "Workers' record of Pantry's writes is not readable.";

const isText = (value: unknown): value is string => typeof value === "string";
const isLines = (value: unknown): boolean => Array.isArray(value) && value.every(isText);
const isKeyBaseline = (value: unknown): boolean => isRecord(value) && isLines(value.original) && isLines(value.written);
const isCloneHolder = (value: unknown): boolean => isRecord(value) && isText(value.sessionId) && value.sessionId !== "" && isText(value.lease) && value.lease !== "";

const cloneRecord = (value: unknown): CloneRecord => {
	if (
		!isRecord(value) || !isText(value.clone) || !isText(value.file) || typeof value.hadFile !== "boolean" || !isRecord(value.keys) ||
		!Object.values(value.keys).every(isKeyBaseline) || !isText(value.holder) || !isText(value.lease) || typeof value.isLeased !== "boolean" ||
		typeof value.configuredAt !== "number" || typeof value.failures !== "number" || (value.failure !== undefined && !isText(value.failure))
	) {
		throw new Error(SHAPE_ERROR);
	}
	const configurationToken = Object.hasOwn(value, "configurationToken") ? value.configurationToken : null;
	if (configurationToken !== null && (!isText(configurationToken) || configurationToken === "")) throw new Error(SHAPE_ERROR);
	const holders = Object.hasOwn(value, "holders") ? value.holders : [{ sessionId: value.holder, lease: value.lease }];
	if (!Array.isArray(holders) || !holders.every(isCloneHolder)) throw new Error(SHAPE_ERROR);
	const mode = Object.hasOwn(value, "mode") ? value.mode : null;
	if (mode !== null && mode !== "shared" && mode !== "isolated") throw new Error(SHAPE_ERROR);
	const stored = Object.hasOwn(value, "connect") ? value.connect : null;
	const connect = stored === null ? null : storedConnectOf(stored);
	if (stored !== null && connect === null) throw new Error(SHAPE_ERROR);
	const parsed = { ...value, configurationToken } as CloneRecord;
	return { ...parsed, holders, mode, connect };
};

const TRANSITIONS_KEY = Symbol.for("tend.userland.database-writes.transitions");
const transitionsOf = (): Map<string, Promise<unknown>> => {
	const shared: unknown = Reflect.get(globalThis, TRANSITIONS_KEY);
	if (shared instanceof Map) return shared;
	const transitions = new Map<string, Promise<unknown>>();
	Reflect.set(globalThis, TRANSITIONS_KEY, transitions);
	return transitions;
};
const transitions = transitionsOf();

export const createDatabaseWrites = ({ root }: { root: string }): DatabaseWritesStore => {
	const serial: DatabaseWritesReader["serial"] = async (operation) => {
		const key = resolve(root);
		const next = (transitions.get(key) ?? Promise.resolve()).then(operation, operation);
		transitions.set(key, next);
		try {
			return await next;
		} finally {
			if (transitions.get(key) === next) transitions.delete(key);
		}
	};
	const list = createPrivateList({
		root,
		name: "database-writes.json",
		key: "clones",
		decode: listShapeOf("clones", cloneRecord, (record) => record.clone, SHAPE_ERROR),
		item: cloneRecord,
		shrink: keepAll,
		shelve: shelveNothing,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
		warn: (line) => console.warn(line),
	});
	const without = (items: CloneRecord[], clone: string): CloneRecord[] => items.filter((record) => record.clone !== clone);
	return {
		serial,
		list: list.read,
		of: async (clone) => (await list.read()).find((record) => record.clone === clone),
		put: (record) => list.mutate((items) => ({ items: [...without(items, record.clone), record], result: undefined })),
		drop: (clone) => list.mutate((items) => ({ items: without(items, clone), result: undefined })),
	};
};

export const databaseWritesOf = (profile: WorkflowProfile, environment: Readonly<Record<string, string | undefined>>): DatabaseWritesStore =>
	createDatabaseWrites({ root: defaultRosterRoot(environment, profile.state.namespace("workers")) });

export const canonicalClone = (cwd: string): Promise<string> => realpath(cwd).catch(() => cwd);

export const configureClone = (store: DatabaseWritesStore, holder: string, cwd: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, mode: LeaseMode, now: () => number, newId: () => string): Promise<Configured> => store.serial(async () => {
	const clone = await canonicalClone(cwd);
	const plan = await planDatabaseConfig(clone, adapter, lease, connect, await store.of(clone));
	await store.put({ ...plan.baseline, holder, lease, holders: [{ sessionId: holder, lease }], mode, connect, isLeased: true, configuredAt: now(), configurationToken: newId(), failures: 0 });
	await writeDatabaseConfig(plan);
	if (!plan.baseline.hadFile) await recordWritten(clone, adapter.file).catch(() => undefined);
	return plan.configured;
});

export const snapshotClone = async (store: DatabaseWritesStore, cwd: string, adapter: DatabaseAdapter): Promise<{ restore(): Promise<void> }> => {
	const clone = await canonicalClone(cwd);
	const path = join(clone, adapter.file);
	const { record, text } = await store.serial(async () => ({ record: await store.of(clone), text: await readOrMissing(path) }));
	return {
		restore: () => store.serial(async () => {
			if (text === undefined) await rm(path, { force: true });
			else await writeFile(path, text, { mode: 0o600 });
			if (record === undefined) await store.drop(clone);
			else await store.put(record);
		}),
	};
};

export const addCloneHolder = (store: DatabaseWritesStore, clone: string, holder: CloneHolder, now: () => number): Promise<CloneRecord> => store.serial(async () => {
	const record = await store.of(clone);
	if (record === undefined) throw new Error(`No record of what Pantry wrote in ${clone}.`);
	const others = record.holders.filter((candidate) => candidate.sessionId !== holder.sessionId);
	const next: CloneRecord = { ...record, holders: [...others, holder], configuredAt: now() };
	await store.put(next);
	return next;
});

export const withoutCloneHolder = (record: CloneRecord, sessionId: string): CloneRecord | null => {
	const holders = record.holders.filter((holder) => holder.sessionId !== sessionId);
	return holders.length === 0 ? null : { ...record, holders };
};

export const putClonesBack = (records: DatabaseWritesStore, holder: string): Promise<void> => records.serial(async () => {
	for (const record of (await records.list()).filter((candidate) => candidate.holders.some((held) => held.sessionId === holder))) {
		const rest = withoutCloneHolder(record, holder);
		if (rest === null) await restoreDatabaseConfig(record);
		else await records.put(rest);
	}
});

export const databaseRestoreChips = (records: readonly CloneRecord[]): ReadonlyMap<string, string> => {
	const chips = new Map<string, string>();
	for (const record of records) {
		if (!record.isLeased && record.failures >= 3 && record.failure !== undefined) {
			for (const holder of record.holders) chips.set(holder.sessionId, `needs you: its clone's .env would not go back after Pantry (${record.failure})`);
		}
	}
	return chips;
};
