import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { exactKeys, isRecord } from "./decode";
import { ensurePrivateDirectory, PrivateFileTooLarge, readPrivateJson, writePrivateJson } from "./private-state";

const MAX_LIST_BYTES = 4 * 1_024 * 1_024;
const RECOVERY_LIST_BYTES = 16 * 1_024 * 1_024;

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
}): PrivateList<T> => {
	let queue: Promise<unknown> = Promise.resolve();
	let decoded: { fingerprint: string; items: T[] } | undefined;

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
			if (Buffer.byteLength(JSON.stringify(published)) > MAX_LIST_BYTES) throw error;
			await shelve(shelved);
			await writePrivateJson(directory, name, published);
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
					await writePrivateJson(directory, name, { version: 1, [key]: published });
				}
				return result;
			}),
	};
};
