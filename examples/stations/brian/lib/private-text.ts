import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { hasCode, isMissing, privateReadableFile, syncPrivateDirectory } from "./private-state";

/**
 * One private text file, under the same discipline as `private-state`'s JSON:
 * owned by this user, mode 0600, never a symlink, bounded, and replaced whole
 * by an fsynced rename — so a crash leaves the old text or the new, never half.
 */

/** The file's text, or "" when there is none. */
export const readPrivateText = async (path: string, { maxBytes, stateError }: { maxBytes: number; stateError: string }): Promise<string> => {
	let handle;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	} catch (error) {
		if (isMissing(error)) return "";
		if (hasCode(error, "ELOOP") || hasCode(error, "EMLINK")) throw new Error(stateError);
		throw error;
	}
	try {
		if (!privateReadableFile(await handle.stat(), maxBytes)) throw new Error(stateError);
		return await handle.readFile("utf8");
	} finally {
		await handle.close();
	}
};

/** Replace the file whole: a fresh 0600 temporary, fsync, rename, then the directory synced. */
export const writePrivateText = async (directory: string, name: string, text: string, stateError: string): Promise<void> => {
	const temporary = join(directory, `.${name}-${randomUUID()}.tmp`);
	const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
	let published = false;
	try {
		await handle.writeFile(text);
		await handle.sync();
		await handle.close();
		await rename(temporary, join(directory, name));
		published = true;
	} finally {
		if (!published) {
			await handle.close().catch(() => {});
			await rm(temporary, { force: true }).catch(() => {});
		}
	}
	await syncPrivateDirectory(directory, stateError);
};
