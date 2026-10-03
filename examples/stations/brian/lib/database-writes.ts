// database-writes.ts — each clone Pantry's configure has touched, by its
// canonical path: the baseline that puts its env file back (taken once,
// before the first write), the holder and lease that stand on it, and how
// often putting it back has failed. Workers is the one writer, in its private
// state beside its roster (never inside the clone); PRs only reads it, to put
// a lane's clone back before its own clone cleanup decides.

import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

import type { DatabaseAdapter } from "./database-adapters";
import { planDatabaseConfig, restoreDatabaseConfig, writeDatabaseConfig, type CloneBaseline } from "./database-config";
import { isRecord } from "./decode";
import type { Configured, DatabaseConnect } from "./pantry-protocol";
import { listShapeOf } from "./private-list";
import { createPrivateList, defaultRosterRoot } from "./worker-roster";
import type { WorkflowProfile } from "./workflow-profile";

/** One clone's record. `isLeased` turns false when its lease ends; Workers
 *  then puts the clone back and forgets the record. */
export type CloneRecord = CloneBaseline & {
	holder: string;
	lease: string;
	isLeased: boolean;
	/** When Workers last configured it (ms): a renew asked earlier says nothing about this lease. */
	configuredAt: number;
	configurationToken: string | null;
	/** Consecutive failed attempts to put it back, and the last reason. */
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
	return { ...value, configurationToken } as CloneRecord;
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
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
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

/** The one record: Workers' state root. */
export const databaseWritesOf = (profile: WorkflowProfile, environment: Readonly<Record<string, string | undefined>>): DatabaseWritesStore =>
	createDatabaseWrites({ root: defaultRosterRoot(environment, profile.state.namespace("workers")) });

/** A checkout by the path it really stands at, so a clone is one record whoever holds it. */
export const canonicalClone = (cwd: string): Promise<string> => realpath(cwd).catch(() => cwd);

/** Point `holder`'s clone at a database (Workers only): the record — its
 *  baseline taken now if the clone has none — is written before the env file. */
export const configureClone = (store: DatabaseWritesStore, holder: string, cwd: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, now: () => number, newId: () => string): Promise<Configured> => store.serial(async () => {
	const clone = await canonicalClone(cwd);
	const plan = await planDatabaseConfig(clone, adapter, lease, connect, await store.of(clone));
	await store.put({ ...plan.baseline, holder, lease, isLeased: true, configuredAt: now(), configurationToken: newId(), failures: 0 });
	await writeDatabaseConfig(plan);
	return plan.configured;
});

/** Every clone `holder` stands on, put back to its baseline. Reads the record only. */
export const putClonesBack = (records: DatabaseWritesReader, holder: string): Promise<void> => records.serial(async () => {
	for (const record of (await records.list()).filter((candidate) => candidate.holder === holder)) await restoreDatabaseConfig(record);
});

export const databaseRestoreChips = (records: readonly CloneRecord[]): ReadonlyMap<string, string> => {
	const chips = new Map<string, string>();
	for (const record of records) {
		if (!record.isLeased && record.failures >= 3 && record.failure !== undefined) {
			chips.set(record.holder, `needs you: its clone's .env would not go back after Pantry (${record.failure})`);
		}
	}
	return chips;
};
