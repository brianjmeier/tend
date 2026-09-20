import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { exactKeys, isRecord } from "./decode";
import { ensurePrivateDirectory, readPrivateJson, writePrivateJson } from "./private-state";

const MAX_LIST_BYTES = 4 * 1_024 * 1_024;

/** One file shape: `{ version: 1, <key>: [...] }` with unique identities —
 *  the envelope every private list is written in, read back. */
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

/** The store a private list hands back: read the whole list, or change it
 *  atomically. */
export type PrivateList<T> = {
	read(): Promise<T[]>;
	mutate<R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R>;
};

/** What the file is right now — inode, last write, size. A write is an
 *  atomic rename, so a new body is always a new inode and the print never
 *  stands for two bodies. Nothing when the file cannot be looked at; the
 *  read that follows says why. */
const fingerprintOf = async (path: string): Promise<string | undefined> => {
	try {
		const info = await lstat(path, { bigint: true });
		return `${info.ino}:${info.mtimeNs}:${info.size}`;
	} catch {
		return undefined;
	}
};

/**
 * One private, atomic, validated list file under the Workers state root.
 * The roster, the cleanup queue and the monitors are the same discipline
 * over three names, so a crash can never leave any of them half-written or
 * world-readable. Each store names its own refusals.
 *
 * The roster is read on every tick and every draw; the file is decoded once
 * per body, and a read whose fingerprint matches the last hands back what it
 * decoded then.
 */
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

	/* The fingerprint is taken before the read: a writer slipping in between
	   changes it, so the body read then is never remembered under its print. */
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
				// Reconciliation runs on every activation; an unchanged file
				// must not be rewritten by the pass that just read it.
				if (JSON.stringify(published) !== JSON.stringify(current)) {
					decoded = undefined;
					await writePrivateJson(directory, name, { version: 1, [key]: published });
				}
				return result;
			}),
	};
};
