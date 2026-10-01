// database-writes.ts — what Pantry's configure changed in each holder's clone,
// kept in Workers' private state beside its roster (never inside the clone),
// so a release can put the clone's env file back the way it found it.

import type { DatabaseWrites } from "./database-config";
import { isRecord } from "./decode";
import { listShapeOf } from "./private-list";
import { createPrivateList } from "./worker-roster";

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
		!isText(value.lease) || typeof value.didCreateFile !== "boolean" || !isRecord(value.keys) || !Object.values(value.keys).every(isKeyWrite)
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
