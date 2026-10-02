import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

/**
 * Private userland state, the one discipline.
 *
 * The roster, the cleanup queue, the specialist recipes and the managed
 * workspace roots all keep small files under `$XDG_STATE_HOME/tend/…` that
 * must be owned by this user, unreadable by anyone else, never a symlink,
 * and written whole or not at all. Each of them used to spell that out for
 * itself, and one former store had drifted to plain `writeFile` in a
 * hard-coded directory. This module is the discipline said
 * once; the stores keep only their own shapes.
 */

/* The slot/namespace grammar lives in lib/slot.ts (node-free); re-exported
   here so every store keeps one import. */
export { UUID_SLOT, validNamespace, validSlot } from "./slot";

/** The base the state root stands under: `$XDG_STATE_HOME`, else `$HOME/.local/state`, both read
 *  from the environment the caller was handed — never the machine's own, so an environment without
 *  either is refused rather than quietly reaching the real home. */
const stateHomeOf = (environment: Readonly<Record<string, string | undefined>>): string => {
	const xdg = environment.XDG_STATE_HOME?.trim();
	if (xdg !== undefined && xdg !== "") return xdg;
	const home = environment.HOME?.trim();
	if (home !== undefined && home !== "") return join(home, ".local", "state");
	throw new Error("The state root needs XDG_STATE_HOME or HOME in the environment it was handed.");
};

/** `$XDG_STATE_HOME/tend/<segments…>`, falling back to `$HOME/.local/state`. */
export const stateRoot = (
	environment: Readonly<Record<string, string | undefined>>,
	...segments: readonly string[]
): string => join(stateHomeOf(environment), "tend", ...segments);

/** A session id as one directory name under a state root. */
export const sessionDirectoryName = (sessionId: string): string => sessionId.replace(/[^A-Za-z0-9_-]/g, "_");

export const hasCode = (error: unknown, code: string): boolean =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	(error as { code?: unknown }).code === code;

export const isMissing = (error: unknown): boolean => hasCode(error, "ENOENT");

const ownedByCurrentUser = (uid: number): boolean => {
	const expected = process.getuid?.();
	return expected === undefined || uid === expected;
};

/** A writer may atomically replace a file after our no-follow open. Its old
 * inode then has zero links but remains the safe snapshot this handle opened. */
export const privateReadableFile = (info: Stats, maxBytes: number): boolean =>
	info.isFile() && ownedByCurrentUser(info.uid) && (info.mode & 0o077) === 0 &&
	(info.nlink === 0 || info.nlink === 1) && info.size <= maxBytes;

/** The directory as this user owns it: no symlink, mode 0700, and the real
 *  path the rest of the store works under. Throws `errorMessage` otherwise. */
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

/** Create the directory privately if it is missing, then prove it. */
export const ensurePrivateDirectory = async (
	configured: string,
	errorMessage: string,
): Promise<string> => {
	const directory = resolve(configured);
	await mkdir(directory, { recursive: true, mode: 0o700 });
	return assertPrivateDirectory(directory, errorMessage);
};

/** Make an atomic rename durable before callers perform work that must not
 * be repeated after a crash. Recheck the opened directory, not just its
 * pathname, and refuse a replacement or permissions change. */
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

/** A path proven to sit under the root — never a sibling, never a parent. */
export const inside = (root: string, candidate: string, errorMessage: string): string => {
	const resolved = resolve(candidate);
	if (!resolved.startsWith(`${root}${sep}`)) throw new Error(errorMessage);
	return resolved;
};

/**
 * Read one private file, or `undefined` when there is none. Refuses a
 * symlink, a hard link, another user's file, a world-readable one, and one
 * larger than `maxBytes`. A body that is not JSON is refused as `shapeError`.
 */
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
		if (!privateReadableFile(info, maxBytes)) {
			throw new Error(stateError);
		}
		return JSON.parse(await handle.readFile("utf8")) as unknown;
	} catch (error) {
		if (error instanceof SyntaxError) throw new Error(shapeError);
		throw error;
	} finally {
		await handle.close();
	}
};

/**
 * Write one private file whole: a fresh 0600 temporary beside it (O_EXCL, no
 * symlink following), fsync, then an atomic rename over the destination. A
 * failure before the rename leaves nothing behind.
 */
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
