// database-writes.ts — what Pantry's configure changed in each holder's clone,
// kept in Workers' private state beside its roster (never inside the clone),
// so whichever station's session lets the clone go can put its env file back
// the way Pantry found it. The record is written ahead of the file.

import type { DatabaseAdapter } from "./database-adapters";
import { planDatabaseConfig, restoreDatabaseConfig, writeDatabaseConfig, type DatabaseWrites } from "./database-config";
import { isRecord } from "./decode";
import type { Configured, DatabaseConnect } from "./pantry-protocol";
import { listShapeOf } from "./private-list";
import { createPrivateList, defaultRosterRoot } from "./worker-roster";
import type { WorkflowProfile } from "./workflow-profile";

/** One holder's writes, and when Workers made them (ms). */
export type HeldWrites = DatabaseWrites & { holder: string; configuredAt: number };

export type DatabaseWritesStore = {
	list(): Promise<HeldWrites[]>;
	of(holder: string): Promise<HeldWrites | undefined>;
	put(writes: HeldWrites): Promise<void>;
	drop(holder: string): Promise<void>;
};

const STATE_ERROR = "Workers' record of Pantry's writes is not private owned state.";
const SHAPE_ERROR = "Workers' record of Pantry's writes is not readable.";

const isText = (value: unknown): value is string => typeof value === "string";
const isKeyWrite = (value: unknown): boolean =>
	isRecord(value) && isText(value.written) && Array.isArray(value.prior) && value.prior.every(isText);

const heldWrites = (value: unknown): HeldWrites => {
	if (
		!isRecord(value) || !isText(value.holder) || typeof value.configuredAt !== "number" || !isText(value.cwd) || !isText(value.file) ||
		!isText(value.lease) || typeof value.didCreateFile !== "boolean" || typeof value.isPending !== "boolean" || !isRecord(value.keys) || !Object.values(value.keys).every(isKeyWrite)
	) {
		throw new Error(SHAPE_ERROR);
	}
	return value as HeldWrites;
};

export const createDatabaseWrites = ({ root }: { root: string }): DatabaseWritesStore => {
	const list = createPrivateList({
		root,
		name: "database-writes.json",
		key: "writes",
		decode: listShapeOf("writes", heldWrites, (writes) => writes.holder, SHAPE_ERROR),
		item: heldWrites,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
	});
	const without = (items: HeldWrites[], holder: string): HeldWrites[] => items.filter((writes) => writes.holder !== holder);
	return {
		list: list.read,
		of: async (holder) => (await list.read()).find((writes) => writes.holder === holder),
		put: (writes) => list.mutate((items) => ({ items: [...without(items, writes.holder), writes], result: undefined })),
		drop: (holder) => list.mutate((items) => ({ items: without(items, holder), result: undefined })),
	};
};

/** The one record every station reads: Workers' state root. */
export const databaseWritesOf = (profile: WorkflowProfile, environment: Readonly<Record<string, string | undefined>> = process.env): DatabaseWritesStore =>
	createDatabaseWrites({ root: defaultRosterRoot(environment, profile.state.namespace("workers")) });

/** Point `holder`'s clone at a database: the undo is recorded pending, the env file written, then the record confirmed. */
export const configureClone = async (store: DatabaseWritesStore, holder: string, cwd: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, at: number): Promise<Configured> => {
	const earlier = await store.of(holder);
	const plan = await planDatabaseConfig(cwd, adapter, lease, connect, earlier?.cwd === cwd ? earlier : undefined);
	await store.put({ ...plan.writes, holder, configuredAt: at });
	try {
		await writeDatabaseConfig(plan);
	} catch (error) {
		if (earlier === undefined) await store.drop(holder);
		else await store.put(earlier);
		throw error;
	}
	await store.put({ ...plan.writes, isPending: false, holder, configuredAt: at });
	return plan.configured;
};

/** `holder`'s clone put back the way Pantry's configure found it. The record
 *  stays for Workers, which gives the lease back and then forgets it. */
export const putCloneBack = async (store: DatabaseWritesStore, holder: string): Promise<void> => {
	const writes = await store.of(holder);
	if (writes !== undefined) await restoreDatabaseConfig(writes);
};

/** `holder`'s clone put back, and its record forgotten. */
export const restoreClone = async (store: DatabaseWritesStore, holder: string): Promise<void> => {
	await putCloneBack(store, holder);
	await store.drop(holder);
};
