import type { ProfileSelection, ProfileMode, PersonalRepository } from "./lib/profile-display";
import type { ManagedCommandRunner } from "./lib/managed-command";
import type { ProfileAccess, ProfileAccessResult } from "./lib/profile-access";
import type { ProfileSelectionStore } from "./lib/profile-selection-store";

export type ProfileDraw = {
	selection: ProfileSelection | null;
	appliedSelection: ProfileSelection | null;
	workAccess?: ProfileAccessResult;
	authenticating?: boolean;
	error?: string;
};

export type ProfileSaveResult = { selection: ProfileSelection; workAccess?: ProfileAccessResult };
export type ProfileSave = ProfileSaveResult;

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
const available: ProfileAccessResult = { kind: "available" };
const same = (left: ProfileSelection, right: ProfileSelection): boolean =>
	left.mode === right.mode && left.personalRepository === right.personalRepository;
const personalOf = (selection: ProfileSelection): ProfileSelection => ({ mode: "personal", personalRepository: selection.personalRepository });

/** Desired configuration and its application receipt intentionally have
 * separate lifecycles: opening or saving Profile never implies application. */
export const createProfileController = ({
	store,
	accessFor = (): ProfileAccess => ({ check: async () => available, authenticate: async () => available }),
}: { store: ProfileSelectionStore; accessFor?: (selection: ProfileSelection) => ProfileAccess }) => {
	let authenticating: Promise<ProfileSaveResult> | undefined;
	let lastWorkAccess: ProfileAccessResult | undefined;
	let lastError: string | undefined;
	const draw = async (workAccess?: ProfileAccessResult, error?: string): Promise<ProfileDraw> => {
		if (workAccess !== undefined) lastWorkAccess = workAccess;
		if (error !== undefined) lastError = error;
		try {
			const [selection, appliedSelection] = await Promise.all([store.read(), store.readApplied()]);
			return {
				selection,
				appliedSelection,
				...(lastWorkAccess === undefined ? {} : { workAccess: lastWorkAccess }),
				...(authenticating === undefined ? {} : { authenticating: true }),
				...(lastError === undefined ? {} : { error: lastError }),
			};
		} catch (failure) {
			return { selection: null, appliedSelection: null, error: messageOf(failure) };
		}
	};
	return {
		draw: async (): Promise<ProfileDraw> => {
			return draw();
		},
		reconcile: async (runner: ManagedCommandRunner): Promise<ProfileDraw> => {
			const current = await draw();
			if (current.selection === null || current.selection.mode === "personal") return current;
			const workAccess = await accessFor(current.selection).check(runner);
			if (workAccess.kind === "available") {
				lastWorkAccess = undefined;
				lastError = undefined;
				return draw();
			}
			if (workAccess.kind === "unavailable") return draw(workAccess, workAccess.message);
			try {
				await store.write(personalOf(current.selection), current.selection);
				return draw(workAccess);
			} catch (error) {
				return draw(workAccess, messageOf(error));
			}
		},
		save: async (input: { selection: ProfileSelection; expected: ProfileSelection }, runner: ManagedCommandRunner): Promise<ProfileSaveResult> => {
			const proposed = input.selection;
			if (proposed.mode === "personal") {
				lastWorkAccess = undefined;
				lastError = undefined;
				return { selection: await store.write(proposed, input.expected) };
			}
			const workAccess = await accessFor(proposed).check(runner);
			if (workAccess.kind === "available") {
				lastWorkAccess = undefined;
				lastError = undefined;
				return { selection: await store.write(proposed, input.expected), workAccess };
			}
			if (workAccess.kind === "unavailable") throw new Error(workAccess.message);
			lastWorkAccess = workAccess;
			return { selection: await store.write(personalOf(proposed), input.expected), workAccess };
		},
		applied: async (expectedDesired: ProfileSelection): Promise<ProfileSelection> => store.acknowledge(expectedDesired),
		authenticate: (expected: ProfileSelection, runner: ManagedCommandRunner): Promise<ProfileSaveResult> => {
			if (authenticating !== undefined) return authenticating;
			authenticating = (async () => {
				const current = await store.read();
				if (!same(current, expected)) throw new Error("The profile selection changed before authentication. Refresh and try again.");
				const workSelection = { mode: "work", personalRepository: expected.personalRepository } as const;
				const workAccess = await accessFor(workSelection).authenticate(runner);
				const latest = await store.read();
				if (workAccess.kind !== "available") {
					lastWorkAccess = workAccess;
					return { selection: latest, workAccess };
				}
				lastWorkAccess = undefined;
				lastError = undefined;
				return { selection: await store.write(workSelection, expected), workAccess };
			})();
			void authenticating.then(
				() => { authenticating = undefined; },
				() => { authenticating = undefined; },
			);
			return authenticating;
		},
	};
};

export type { ProfileMode, PersonalRepository, ProfileSelection };
