import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { exactKeys, isRecord } from "./decode";
import { ensurePrivateDirectory, readPrivateJson, writePrivateJson } from "./private-state";

const MAX_LIST_BYTES = 4 * 1_024 * 1_024;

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
	stateError,
	shapeError,
}: {
	root: string;
	name: string;
	key: string;
	decode: (value: unknown) => T[];
	item: (value: unknown) => T;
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

	const readList = async (directory: string): Promise<T[]> => {
		const path = join(directory, name);
		const fingerprint = await fingerprintOf(path);
		if (decoded !== undefined && decoded.fingerprint === fingerprint) return [...decoded.items];
		const parsed = await readPrivateJson(path, { maxBytes: MAX_LIST_BYTES, stateError, shapeError });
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
				const published = items.map(item);
				if (JSON.stringify(published) !== JSON.stringify(current)) {
					decoded = undefined;
					await writePrivateJson(directory, name, { version: 1, [key]: published });
				}
				return result;
			}),
	};
};
