import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { exactKeys, isRecord } from "./decode";
import { assertPrivateDirectory, ensurePrivateDirectory, PrivateFileTooLarge, readPrivateJson, writePrivateJson } from "./private-state";

const MAX_LIST_BYTES = 4 * 1_024 * 1_024;
const RECOVERY_LIST_BYTES = 16 * 1_024 * 1_024;
const WARN_LIST_BYTES = Math.floor(MAX_LIST_BYTES * 0.75);
const NAMED_FIELDS = 3;

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? "");

export const biggestFields = (items: readonly unknown[], count: number): { field: string; bytes: number }[] => {
	const totals = new Map<string, number>();
	for (const item of items) {
		if (typeof item !== "object" || item === null) continue;
		for (const [field, value] of Object.entries(item)) totals.set(field, (totals.get(field) ?? 0) + bytesOf(value));
	}
	return [...totals].map(([field, bytes]) => ({ field, bytes })).sort((a, b) => b.bytes - a.bytes).slice(0, count);
};

export const listShapeOf =
	<T>(key: string, item: (value: unknown) => T, identity: (value: T) => string, shapeError: string) =>
	(value: unknown): T[] => {
		const refuse = (): never => {
			throw new Error(shapeError);
		};
		if (!isRecord(value) || !exactKeys(value, ["version", key])) return refuse();
		const list = value[key];
		if (value.version !== 1 || !Array.isArray(list)) return refuse();
		const items = list.map(item);
		if (new Set(items.map(identity)).size !== items.length) return refuse();
		return items;
	};

export const keepAll = <T>(items: T[]): { items: T[]; shelved: unknown[] } => ({ items, shelved: [] });

export const shelveNothing = async (): Promise<void> => {};

export type PrivateList<T> = {
	read(): Promise<T[]>;
	mutate<R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R>;
};

const fingerprintOf = async (path: string): Promise<string | undefined> => {
	try {
		const info = await lstat(path, { bigint: true });
		return `${info.ino}:${info.mtimeNs}:${info.size}`;
	} catch {
		return undefined;
	}
};

export const privateListReaderOf = <T>({
	root,
	name,
	decode,
	stateError,
	shapeError,
}: {
	root: string;
	name: string;
	decode: (value: unknown) => T[];
	stateError: string;
	shapeError: string;
}): Pick<PrivateList<T>, "read"> => {
	let decoded: { fingerprint: string; items: T[] } | undefined;
	return {
		read: async (): Promise<T[]> => {
			const path = join(root, name);
			const fingerprint = await fingerprintOf(path);
			if (fingerprint !== undefined) await assertPrivateDirectory(resolve(root), stateError);
			if (decoded !== undefined && decoded.fingerprint === fingerprint) return [...decoded.items];
			const parsed = await readPrivateJson(path, { maxBytes: MAX_LIST_BYTES, stateError, shapeError });
			const items = parsed === undefined ? [] : decode(parsed);
			decoded = fingerprint === undefined ? undefined : { fingerprint, items };
			return [...items];
		},
	};
};

export const privateListOf = <T>({
	root,
	name,
	key,
	decode,
	item,
	shrink,
	shelve,
	stateError,
	shapeError,
	warn,
}: {
	root: string;
	name: string;
	key: string;
	decode: (value: unknown) => T[];
	item: (value: unknown) => T;
	shrink: (items: T[]) => { items: T[]; shelved: unknown[] };
	shelve: (records: unknown[]) => Promise<void>;
	stateError: string;
	shapeError: string;
	warn: (line: string) => void;
}): PrivateList<T> => {
	let queue: Promise<unknown> = Promise.resolve();
	let decoded: { fingerprint: string; items: T[] } | undefined;
	let warnedNearLimit = false;

	const publish = async (directory: string, published: Record<string, unknown>): Promise<void> => {
		const bytes = bytesOf(published);
		await writePrivateJson(directory, name, published);
		if (bytes <= WARN_LIST_BYTES) {
			warnedNearLimit = false;
			return;
		}
		if (warnedNearLimit) return;
		warnedNearLimit = true;
		const fields = biggestFields(published[key] as unknown[], NAMED_FIELDS).map(({ field, bytes: each }) => `${field} ${each} bytes`).join(", ");
		warn(`${join(directory, name)} is ${bytes} bytes after compaction, past 75% of its ${MAX_LIST_BYTES}-byte limit; the biggest fields are ${fields}.`);
	};

	const serialized = <R>(operation: () => Promise<R>): Promise<R> => {
		const next = queue.then(operation, operation);
		queue = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	};

	const readBounded = async (directory: string, path: string): Promise<unknown> => {
		try {
			return await readPrivateJson(path, { maxBytes: MAX_LIST_BYTES, stateError, shapeError });
		} catch (error) {
			if (!(error instanceof PrivateFileTooLarge)) throw error;
			const oversized = decode(await readPrivateJson(path, { maxBytes: RECOVERY_LIST_BYTES, stateError, shapeError }));
			const { items: shrunk, shelved } = shrink(oversized);
			const published = { version: 1, [key]: shrunk.map(item) };
			if (bytesOf(published) > MAX_LIST_BYTES) throw error;
			await shelve(shelved);
			warn(`${path} was over its ${MAX_LIST_BYTES}-byte limit; it was compacted to ${bytesOf(published)} bytes and read on.`);
			await publish(directory, published);
			return published;
		}
	};

	const readList = async (directory: string): Promise<T[]> => {
		const path = join(directory, name);
		const fingerprint = await fingerprintOf(path);
		if (decoded !== undefined && decoded.fingerprint === fingerprint) return [...decoded.items];
		const parsed = await readBounded(directory, path);
		const items = parsed === undefined ? [] : decode(parsed);
		decoded = fingerprint === undefined ? undefined : { fingerprint, items };
		return [...items];
	};

	return {
		read: (): Promise<T[]> =>
			serialized(async () => readList(await ensurePrivateDirectory(root, stateError))),
		mutate: <R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R> =>
			serialized(async () => {
				const directory = await ensurePrivateDirectory(root, stateError);
				const current = await readList(directory);
				const { items, result } = change(current);
				const shrunk = shrink(items);
				const published = shrunk.items.map(item);
				if (JSON.stringify(published) !== JSON.stringify(current)) {
					decoded = undefined;
					await shelve(shrunk.shelved);
					await publish(directory, { version: 1, [key]: published });
				}
				return result;
			}),
	};
};
