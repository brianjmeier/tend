import { readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import { readPrivateJson, writePrivateJson } from "./private-state";
import { profileSelectionOf, type ProfileSelection } from "./profile-display";

const staleSelectionError = "The profile selection changed before this save. Refresh and try again.";
const receiptName = ".applied-selection.json";

const sameSelection = (left: ProfileSelection, right: ProfileSelection): boolean =>
	left.mode === right.mode && left.personalRepository === right.personalRepository;

export type ProfileSelectionStore = {
	file: string;
	read(): Promise<ProfileSelection>;
	readApplied(): Promise<ProfileSelection | null>;
	write(selection: ProfileSelection, expected?: ProfileSelection): Promise<ProfileSelection>;
	acknowledge(expectedDesired: ProfileSelection): Promise<ProfileSelection>;
};

/** Resolve the composition-owned source. The Workers profile link is the only
 * runtime route Profile follows, so Profile itself never gets a configuration
 * link or a statically imported mutable selection. */
export const profileSelectionPath = async (
	environment: Readonly<Record<string, string | undefined>> = process.env,
	{
		workersProfileDirectory = join(homedir(), ".config", "tend", "contexts", "workers", "profile"),
		configurationDirectory,
	}: { workersProfileDirectory?: string; configurationDirectory?: string } = {},
): Promise<string> => {
	const configured = environment.TEND_PROFILE_SELECTION_PATH?.trim();
	if (configured) return realpath(configured);
	if (configurationDirectory !== undefined) return realpath(join(configurationDirectory, "selection.json"));
	return realpath(join(await realpath(workersProfileDirectory), "selection.json"));
};

export const createProfileSelectionStore = ({ file }: { file: string }): ProfileSelectionStore => {
	let pending = Promise.resolve();
	const serial = <T>(operation: () => Promise<T>): Promise<T> => {
		const result = pending.then(operation, operation);
		pending = result.then(() => undefined, () => undefined);
		return result;
	};
	const read = async (): Promise<ProfileSelection> =>
		profileSelectionOf(JSON.parse(await readFile(file, "utf8")) as unknown);
	const readApplied = async (): Promise<ProfileSelection | null> => {
		const receipt = await readPrivateJson(join(dirname(file), receiptName), {
			maxBytes: 1024,
			stateError: "The applied profile receipt is unsafe.",
			shapeError: "The applied profile receipt is invalid.",
		});
		return receipt === undefined ? null : profileSelectionOf(receipt);
	};

	return {
		file,
		read: () => serial(read),
		readApplied: () => serial(readApplied),
		write: (selection, expected) =>
			serial(async () => {
				const next = profileSelectionOf(selection);
				const current = await read();
				if (expected !== undefined && !sameSelection(current, profileSelectionOf(expected))) {
					throw new Error(staleSelectionError);
				}
				if (sameSelection(current, next)) return current;
				await writePrivateJson(dirname(file), basename(file), next);
				return next;
			}),
		acknowledge: (expectedDesired) =>
			serial(async () => {
				const expected = profileSelectionOf(expectedDesired);
				const current = await read();
				if (!sameSelection(current, expected)) throw new Error(staleSelectionError);
				await writePrivateJson(dirname(file), receiptName, expected);
				return expected;
			}),
	};
};
