import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { isRecord } from "./decode";
import { messageOf } from "./errors";

export { isRecord } from "./decode";

export type DurableFileLoad<T> =
	| { ok: true; value: T }
	| {
			ok: false;
			phase: "read" | "decode";
			error: string;
			cause: unknown;
	  };

export type DurableFileDecoder<T> = {
	decode: (value: unknown) => T;
	missing: () => T;
};

/** Bounded free text from a decoded file: prose, so newlines are legitimate.
 *  Identifiers are `boundedText` in the worker layer, which additionally
 *  rejects control characters — a summary would fail that check. */
export const boundedProse = (value: unknown, noun: string, maximum: number): string => {
	if (typeof value !== "string") throw new Error(`The ${noun} must be text.`);
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maximum) {
		throw new Error(`The ${noun} must be between 1 and ${maximum} characters.`);
	}
	return trimmed;
};

const isMissingFile = (error: unknown): boolean =>
	isRecord(error) && error.code === "ENOENT";

const readFailure = <T>(error: unknown, missing: () => T): DurableFileLoad<T> =>
	isMissingFile(error)
		? { ok: true, value: missing() }
		: { ok: false, phase: "read", error: messageOf(error), cause: error };

const decode = <T>(raw: string, decoder: (value: unknown) => T): DurableFileLoad<T> => {
	try {
		return { ok: true, value: decoder(JSON.parse(raw)) };
	} catch (error) {
		return { ok: false, phase: "decode", error: messageOf(error), cause: error };
	}
};

/** One temporary per save, never per process: two saves of one path
 *  overlapping in the same daemon (the prs loop and a press both saving
 *  board.json) shared `.tmp-<pid>`, and the second rename found nothing —
 *  "ENOENT … rename board.json.tmp-1148979 -> board.json" (2026-08-27). */
const pathsFor = (path: string) => ({
	directory: dirname(path),
	backup: `${path}.bak`,
	temporary: `${path}.tmp-${randomUUID()}`,
});

/** Overlapping async saves of one path land in call order, last value on
 *  disk — the backup copy and the rename of one save never straddle another's. */
const saves = new Map<string, Promise<unknown>>();
const oneSaveAtATime = <T>(path: string, save: () => Promise<T>): Promise<T> => {
	const previous = saves.get(path) ?? Promise.resolve();
	const current = previous.then(save, save);
	saves.set(path, current.catch(() => undefined));
	return current;
};

const serialized = <T>(value: T): string => `${JSON.stringify(value, null, 2)}\n`;

/** Load and strictly decode a durable JSON file without blocking the caller. */
export const loadDurableFile = async <T>(
	path: string,
	decoder: DurableFileDecoder<T>,
): Promise<DurableFileLoad<T>> => {
	let raw: string;
	try {
		raw = await readFile(path, "utf8");
	} catch (error) {
		return readFailure(error, decoder.missing);
	}
	return decode(raw, decoder.decode);
};

/** Load and strictly decode a durable JSON file synchronously. */
export const loadDurableFileSync = <T>(
	path: string,
	decoder: DurableFileDecoder<T>,
): DurableFileLoad<T> => {
	let raw: string;
	try {
		raw = readFileSync(path, "utf8");
	} catch (error) {
		return readFailure(error, decoder.missing);
	}
	return decode(raw, decoder.decode);
};

/** Back up the previous contents, then atomically replace a durable JSON file. */
export const saveDurableFile = <T>(path: string, value: T): Promise<void> =>
	oneSaveAtATime(path, async () => {
		const paths = pathsFor(path);
		await mkdir(paths.directory, { recursive: true });
		try {
			await copyFile(path, paths.backup);
		} catch {
			/* First write — there is no previous file to back up. */
		}
		await writeFile(paths.temporary, serialized(value), "utf8");
		await rename(paths.temporary, path);
	});

/** Synchronous surface over the same durable JSON format and file protocol. */
export const saveDurableFileSync = <T>(path: string, value: T): void => {
	const paths = pathsFor(path);
	mkdirSync(paths.directory, { recursive: true });
	try {
		copyFileSync(path, paths.backup);
	} catch {
		/* First write — there is no previous file to back up. */
	}
	writeFileSync(paths.temporary, serialized(value), "utf8");
	renameSync(paths.temporary, path);
};
