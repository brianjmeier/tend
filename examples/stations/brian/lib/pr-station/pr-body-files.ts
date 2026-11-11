import { constants } from "node:fs";
import { mkdir, open, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export type BodyFiles = {
	read(path: string): Promise<string | null>;
	write(path: string, text: string): Promise<void>;
	remove(path: string): Promise<void>;
};

export const BODY_FOLDER = join(".git", "tend", "pr-bodies");

const isMissing = (error: unknown): boolean => (error as { code?: unknown }).code === "ENOENT";

const confined = async (path: string): Promise<void> => {
	const folder = dirname(path);
	const checkout = folder.slice(0, -BODY_FOLDER.length - 1);
	if (!folder.endsWith(`/${BODY_FOLDER}`) || (await realpath(folder)) !== join(await realpath(checkout), BODY_FOLDER)) throw new Error(`${folder} leads outside its checkout, so the description file was not touched. Remove the link there and call openBody again.`);
};

export const bodyFilesOnDisk: BodyFiles = {
	read: async (path) => {
		try {
			await confined(path);
			const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
			try { return await file.readFile("utf8"); }
			finally { await file.close(); }
		} catch (error) {
			if (isMissing(error)) return null;
			throw error;
		}
	},
	write: async (path, text) => {
		await mkdir(dirname(path), { recursive: true, mode: 0o700 });
		await confined(path);
		const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
		try { await file.writeFile(text); }
		finally { await file.close(); }
	},
	remove: async (path) => { await rm(path, { force: true }); },
};
