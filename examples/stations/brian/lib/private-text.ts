import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { hasCode, isMissing, privateReadableFile, syncPrivateDirectory } from "./private-state";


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
