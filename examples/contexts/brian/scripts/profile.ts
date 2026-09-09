#!/usr/bin/env bun
import { join } from "node:path";

import {
	isPersonalRepository,
	isProfileMode,
	type ProfileSelection,
} from "../lib/profile-display";
import { createProfileSelectionStore, profileSelectionPath } from "../lib/profile-selection-store";

const selectionPath = (): Promise<string> =>
	profileSelectionPath(process.env, { configurationDirectory: join(import.meta.dir, "..", "configuration") });

const usage = (): never => {
	throw new Error("Usage: bun scripts/profile.ts show | set work|personal [--repository tend|michiadas]");
};

export const runProfileCli = async (
	arguments_: readonly string[],
	file?: string,
): Promise<string> => {
	const store = createProfileSelectionStore({ file: file ?? await selectionPath() });
	if (arguments_.length === 1 && arguments_[0] === "show") {
		return JSON.stringify(await store.read());
	}
	const mode = arguments_[1];
	if (arguments_[0] !== "set" || !isProfileMode(mode)) return usage();
	let repository: string | undefined;
	if (arguments_.length === 4 && arguments_[2] === "--repository") repository = arguments_[3];
	else if (arguments_.length !== 2) usage();
	if (repository !== undefined && !isPersonalRepository(repository)) return usage();
	const current = await store.read();
	const next: ProfileSelection = {
		mode,
		personalRepository: repository ?? current.personalRepository,
	};
	await store.write(next, current);
	return `Selected ${next.mode} profile${next.mode === "personal" ? ` (${next.personalRepository})` : ""}. Open Profile to Apply or retry this selection.`;
};

if (import.meta.main) {
	runProfileCli(Bun.argv.slice(2))
		.then((message) => console.log(message))
		.catch((error: unknown) => {
			console.error(error instanceof Error ? error.message : String(error));
			process.exitCode = 1;
		});
}
