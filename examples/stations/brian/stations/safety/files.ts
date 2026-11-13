import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { hasCode, isMissing } from "./lib/private-state";
import type { Transcripts } from "./brian-said";
import type { HeldChecks } from "./reviewer";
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
	list: async (path) => {
		try {
			return await readdir(path);
		} catch (error) {
			if (isMissing(error) || hasCode(error, "ENOTDIR")) return null;
			throw error;
		}
	},
	write: async (path, text) => {
		await mkdir(dirname(path), { recursive: true });
		const temporary = `${path}.tmp-${randomUUID()}`;
		await writeFile(temporary, text, "utf8");
		await rename(temporary, path);
	},
};

const HELD_CHECKS = Symbol.for("tend.safety.held-checks");

export const processHeldChecks = (): HeldChecks => {
	const process = globalThis as { [HELD_CHECKS]?: HeldChecks };
	process[HELD_CHECKS] ??= new Map();
	return process[HELD_CHECKS];
};

const TRANSCRIPTS = Symbol.for("tend.safety.transcripts");

export const processTranscripts = (): Transcripts => {
	const process = globalThis as { [TRANSCRIPTS]?: Transcripts };
	process[TRANSCRIPTS] ??= new Map();
	return process[TRANSCRIPTS];
};
