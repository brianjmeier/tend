/* The repositories Tend manages: where each is cloned from, its default
   branch, and the one list every enum, whitelist and decoder derives from. */

import { EXAMPLE_WORKFLOW_SETTINGS } from "./workflow-settings";

/** A catalog of managed repositories keyed by name: where a managed root
 *  clones each from, and the branch it stands on by default. */
export type ManagedRepositories = Readonly<
	Record<string, Readonly<{ origin: string; defaultBranch: string }>>
>;

/** A repository name the catalog admits. */
export type ManagedRepository = string;

/** The catalog a station's list makes: each `"owner/name"` is keyed by its
 *  name and cloned from its GitHub SSH origin on `main`. */
export const repositoriesOf = (entries: readonly string[]): ManagedRepositories =>
	Object.freeze(
		Object.fromEntries(
			entries.map((entry) => {
				const name = entry.slice(entry.lastIndexOf("/") + 1);
				return [name, Object.freeze({ origin: `git@github.com:${entry}.git`, defaultBranch: "main" })];
			}),
		),
	);

/** Today's sanitized example catalog. */
export const REPOSITORIES = repositoriesOf(EXAMPLE_WORKFLOW_SETTINGS.repositories);

/** Every repository in the example catalog, in declaration order. */
export const MANAGED_REPOSITORIES: readonly ManagedRepository[] = Object.freeze(Object.keys(REPOSITORIES));

export const isManagedRepository = (
	value: unknown,
	catalog: ManagedRepositories = REPOSITORIES,
): value is ManagedRepository =>
	typeof value === "string" && Object.hasOwn(catalog, value);

/** The managed repository a setting names, or the refusal that names the setting. */
export const managedRepositoryOf = (
	value: string,
	where: string,
	catalog: ManagedRepositories = REPOSITORIES,
): ManagedRepository => {
	if (!isManagedRepository(value, catalog)) {
		throw new Error(`${where} must be one of: ${Object.keys(catalog).join(", ")}.`);
	}
	return value;
};

/** The repository as GitHub names it (`owner/name`), read off the managed origin. */
export const githubNameOf = (
	repository: ManagedRepository,
	catalog: ManagedRepositories = REPOSITORIES,
): string => {
	const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(catalog[repository].origin);
	if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${repository}.`);
	return `${match[1]}/${match[2]}`;
};

/** The branch a repository is cloned from when the caller names none. */
export const managedDefaultBranch = (
	repository: ManagedRepository,
	catalog: ManagedRepositories = REPOSITORIES,
): string => catalog[repository].defaultBranch;
