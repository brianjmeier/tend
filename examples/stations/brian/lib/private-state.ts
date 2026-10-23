import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";


export { UUID_SLOT, validNamespace, validSlot } from "./slot";

const stateHomeOf = (environment: Readonly<Record<string, string | undefined>>): string => {
	const xdg = environment.XDG_STATE_HOME?.trim();
	if (xdg !== undefined && xdg !== "") return xdg;
	const home = environment.HOME?.trim();
	if (home !== undefined && home !== "") return join(home, ".local", "state");
	throw new Error("The state root needs XDG_STATE_HOME or HOME in the environment it was handed.");
};

export const stateRoot = (
	environment: Readonly<Record<string, string | undefined>>,
	...segments: readonly string[]
): string => join(stateHomeOf(environment), "tend", ...segments);

export const sessionDirectoryName = (sessionId: string): string => sessionId.replace(/[^A-Za-z0-9_-]/g, "_");

export const hasCode = (error: unknown, code: string): boolean =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	(error as { code?: unknown }).code === code;

export const isMissing = (error: unknown): boolean => hasCode(error, "ENOENT");

export const whenMissing = async <T>(read: Promise<T>, missing: T): Promise<T> => {
	try {
		return await read;
	} catch (error) {
		if (isMissing(error)) return missing;
		throw error;
	}
};

export const ownedByCurrentUser = (uid: number): boolean => {
	const expected = process.getuid?.();
	return expected === undefined || uid === expected;
};

export const privateReadableFile = (info: Stats, maxBytes: number): boolean =>
	info.isFile() && ownedByCurrentUser(info.uid) && (info.mode & 0o077) === 0 &&
	(info.nlink === 0 || info.nlink === 1) && info.size <= maxBytes;

export const assertPrivateDirectory = async (
	path: string,
	errorMessage: string,
): Promise<string> => {
	let info;
	try {
		info = await lstat(path);
	} catch (error) {
		if (isMissing(error)) throw new Error(errorMessage);
		throw error;
	}
	if (
		info.isSymbolicLink() ||
		!info.isDirectory() ||
		!ownedByCurrentUser(info.uid) ||
		(info.mode & 0o077) !== 0
	) {
		throw new Error(errorMessage);
	}
	return realpath(path);
};

export const ensurePrivateDirectory = async (
	configured: string,
	errorMessage: string,
): Promise<string> => {
	const directory = resolve(configured);
	await mkdir(directory, { recursive: true, mode: 0o700 });
	return assertPrivateDirectory(directory, errorMessage);
};

export const syncPrivateDirectory = async (directory: string, errorMessage: string): Promise<void> => {
	const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
	try {
		const info = await handle.stat();
		if (!info.isDirectory() || !ownedByCurrentUser(info.uid) || (info.mode & 0o077) !== 0) throw new Error(errorMessage);
		await handle.sync();
	} finally {
		await handle.close();
	}
};

export const inside = (root: string, candidate: string, errorMessage: string): string => {
	const resolved = resolve(candidate);
	if (!resolved.startsWith(`${root}${sep}`)) throw new Error(errorMessage);
	return resolved;
};

export class PrivateFileTooLarge extends Error {
	constructor(path: string, size: number, maxBytes: number) {
		super(`${path} is ${size} bytes; the limit is ${maxBytes} bytes.`);
	}
}

export const readPrivateJson = async (
	path: string,
	{ maxBytes, stateError, shapeError }: { maxBytes: number; stateError: string; shapeError: string },
): Promise<unknown | undefined> => {
	let handle;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	} catch (error) {
		if (isMissing(error)) return undefined;
		if (hasCode(error, "ELOOP") || hasCode(error, "EMLINK")) throw new Error(stateError);
		throw error;
	}
	try {
		const info = await handle.stat();
		if (!privateReadableFile(info, Number.MAX_SAFE_INTEGER)) throw new Error(stateError);
		if (info.size > maxBytes) throw new PrivateFileTooLarge(path, info.size, maxBytes);
		return JSON.parse(await handle.readFile("utf8")) as unknown;
	} catch (error) {
		if (error instanceof SyntaxError) throw new Error(shapeError);
		throw error;
	} finally {
		await handle.close();
	}
};

export const appendPrivateLines = async (
	directory: string,
	name: string,
	records: readonly unknown[],
	stateError: string,
): Promise<void> => {
	const existed = await lstat(join(directory, name)).then(() => true, () => false);
	const handle = await open(
		join(directory, name),
		constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW,
		0o600,
	);
	try {
		if (!privateReadableFile(await handle.stat(), Number.MAX_SAFE_INTEGER)) throw new Error(stateError);
		await handle.writeFile(records.map((record) => `${JSON.stringify(record)}\n`).join(""));
		await handle.sync();
	} finally {
		await handle.close();
	}
	if (!existed) await syncPrivateDirectory(directory, stateError);
};

export const writePrivateJson = async (
	directory: string,
	name: string,
	value: unknown,
): Promise<void> => {
	const file = join(directory, name);
	const temporary = join(directory, `.${name}-${randomUUID()}.tmp`);
	const handle = await open(
		temporary,
		constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
		0o600,
	);
	let published = false;
	try {
		await handle.writeFile(`${JSON.stringify(value)}\n`);
		await handle.sync();
		await handle.close();
		await rename(temporary, file);
		published = true;
	} finally {
		if (!published) {
			await handle.close().catch(() => {});
			await rm(temporary, { force: true }).catch(() => {});
		}
	}
};
