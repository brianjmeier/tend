import { join } from "node:path";

import { isManagedRepository, type ManagedRepository } from "./managed-workspaces";
import {
	ensurePrivateDirectory,
	inside,
	readPrivateJson,
	stateRoot,
	validNamespace,
	validSlot,
	writePrivateJson,
} from "./private-state";

/**
 * What a specialist's clone was made from, kept so it can be made again.
 *
 * A specialist session's display name carries its subject and its slot, and
 * the slot is enough to reclaim the clone — but not enough to rebuild one: the
 * repository and branch were the caller's, and the clone's own metadata leaves
 * with the clone. This is the Workers roster's one durable idea, reduced to
 * what a reactive context needs: one small private file per slot, written
 * before the clone is prepared and deliberately kept when the clone is
 * reclaimed, so `restore` can reprovision the same managed path before an
 * archived session returns.
 */
export type SpecialistRecipe = {
	slot: string;
	repository: ManagedRepository;
	branch: string;
};

export interface SpecialistRecipes {
	/** Durable intent before the side effect: recorded before the clone. */
	record(recipe: SpecialistRecipe): Promise<void>;
	/** The recipe for a slot, or nothing when none was ever recorded. */
	read(slot: string): Promise<SpecialistRecipe | undefined>;
}

const STATE_ERROR = "The specialist recipe store is not private owned state.";
const SHAPE_ERROR = "The specialist recipe file is not a valid recipe.";
const MAX_RECIPE_BYTES = 4_096;

const exactRecipe = (value: unknown, slot: string): SpecialistRecipe => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(SHAPE_ERROR);
	}
	const record = value as Record<string, unknown>;
	if (
		Object.keys(record).sort().join(",") !== "branch,repository,slot,version" ||
		record.version !== 1 ||
		record.slot !== slot ||
		typeof record.branch !== "string" ||
		record.branch.length === 0 ||
		!isManagedRepository(record.repository)
	) {
		throw new Error(SHAPE_ERROR);
	}
	return { slot, repository: record.repository, branch: record.branch };
};

export const createSpecialistRecipes = ({
	namespace,
	root = stateRoot(process.env, validNamespace(namespace), "recipes"),
}: {
	namespace: string;
	root?: string;
}): SpecialistRecipes => {
	validNamespace(namespace);
	const fileFor = async (slot: string): Promise<{ root: string; path: string }> => {
		const ownedRoot = await ensurePrivateDirectory(root, STATE_ERROR);
		return {
			root: ownedRoot,
			path: inside(ownedRoot, join(ownedRoot, `${validSlot(slot)}.json`), STATE_ERROR),
		};
	};

	return {
		record: async (recipe) => {
			const { root: ownedRoot } = await fileFor(recipe.slot);
			if (!isManagedRepository(recipe.repository)) {
				throw new Error("The managed workspace repository is invalid.");
			}
			if (recipe.branch.length === 0) {
				throw new Error("The managed workspace branch is invalid.");
			}
			/* Recording is idempotent: a retried spawn writes the same bytes, and
			   a slot is never reused with a different recipe. */
			await writePrivateJson(ownedRoot, `${recipe.slot}.json`, {
				version: 1,
				slot: recipe.slot,
				repository: recipe.repository,
				branch: recipe.branch,
			});
		},
		read: async (slot) => {
			const { path } = await fileFor(slot);
			const parsed = await readPrivateJson(path, {
				maxBytes: MAX_RECIPE_BYTES,
				stateError: STATE_ERROR,
				shapeError: SHAPE_ERROR,
			});
			return parsed === undefined ? undefined : exactRecipe(parsed, slot);
		},
	};
};
