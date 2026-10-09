import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";

import { isMissing } from "./lib/private-state";
import type { SafetyFiles } from "./station";

export const realSafetyFiles: SafetyFiles = {
	read: async (path) => {
		try {
			return await readFile(path, "utf8");
		} catch (error) {
			if (isMissing(error)) return null;
			throw error;
		}
	},
	write: async (path, text) => {
		const temporary = `${path}.tmp-${randomUUID()}`;
		await writeFile(temporary, text, "utf8");
		await rename(temporary, path);
	},
};
