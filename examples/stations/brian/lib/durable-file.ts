import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { messageOf } from "./errors";
import { isMissing } from "./private-state";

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

export const boundedProse = (value: unknown, noun: string, maximum: number): string => {
	if (typeof value !== "string") throw new Error(`The ${noun} must be text.`);
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maximum) {
		throw new Error(`The ${noun} must be between 1 and ${maximum} characters.`);
	}
	return trimmed;
};

const readFailure = <T>(error: unknown, missing: () => T): DurableFileLoad<T> =>
	isMissing(error)
		? { ok: true, value: missing() }
		: { ok: false, phase: "read", error: messageOf(error), cause: error };

const decode = <T>(raw: string, decoder: (value: unknown) => T): DurableFileLoad<T> => {
	try {
		return { ok: true, value: decoder(JSON.parse(raw)) };
	} catch (error) {
		return { ok: false, phase: "decode", error: messageOf(error), cause: error };
	}
};

const pathsFor = (path: string) => ({
	directory: dirname(path),
	backup: `${path}.bak`,
	temporary: `${path}.tmp-${randomUUID()}`,
});

const saves = new Map<string, Promise<unknown>>();
const oneSaveAtATime = <T>(path: string, save: () => Promise<T>): Promise<T> => {
	const previous = saves.get(path) ?? Promise.resolve();
	const current = previous.then(save, save);
	saves.set(path, current.catch(() => undefined));
	return current;
};

const serialized = <T>(value: T): string => `${JSON.stringify(value, null, 2)}\n`;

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

export const saveDurableFile = <T>(path: string, value: T): Promise<void> =>
	oneSaveAtATime(path, async () => {
		const paths = pathsFor(path);
		await mkdir(paths.directory, { recursive: true, mode: 0o700 });
		try {
			await copyFile(path, paths.backup);
		} catch {
		}
		await writeFile(paths.temporary, serialized(value), { encoding: "utf8", mode: 0o600 });
		await rename(paths.temporary, path);
	});

export const saveDurableFileSync = <T>(path: string, value: T): void => {
	const paths = pathsFor(path);
	mkdirSync(paths.directory, { recursive: true, mode: 0o700 });
	try {
		copyFileSync(path, paths.backup);
	} catch {
	}
	writeFileSync(paths.temporary, serialized(value), { encoding: "utf8", mode: 0o600 });
	renameSync(paths.temporary, path);
};
