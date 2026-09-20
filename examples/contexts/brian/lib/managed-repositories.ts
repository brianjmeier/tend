/* The repositories Tend manages: where each is cloned from, its default
   branch, and the one list every enum, whitelist and decoder derives from. */

export const REPOSITORIES = Object.freeze({
	monorepo: Object.freeze({
		origin: "git@github.com:example-org/monorepo.git",
		defaultBranch: "main",
	}),
	"ai-sharing": Object.freeze({
		origin: "git@github.com:example-org/ai-sharing.git",
		defaultBranch: "main",
	}),
	michiadas: Object.freeze({
		origin: "git@github.com:brianjmeier/michiadas.git",
		defaultBranch: "main",
	}),
	tend: Object.freeze({
		origin: "git@github.com:brianjmeier/tend.git",
		defaultBranch: "main",
	}),
});

export type ManagedRepository = keyof typeof REPOSITORIES;

/** Every repository Tend manages, in declaration order. */
export const MANAGED_REPOSITORIES = Object.freeze(
	Object.keys(REPOSITORIES) as ManagedRepository[],
);

export const isManagedRepository = (value: unknown): value is ManagedRepository =>
	typeof value === "string" && Object.hasOwn(REPOSITORIES, value);

/** The managed repository a setting names, or the refusal that names the setting. */
export const managedRepositoryOf = (name: string, setting: string): ManagedRepository => {
	if (!isManagedRepository(name)) {
		throw new Error(`${setting} must be one of: ${MANAGED_REPOSITORIES.join(", ")}.`);
	}
	return name;
};

/** The repository as GitHub names it (`owner/name`), read off the managed origin. */
export const githubNameOf = (repository: ManagedRepository): string => {
	const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(REPOSITORIES[repository].origin);
	if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${repository}.`);
	return `${match[1]}/${match[2]}`;
};

/** Where a managed root clones each repository from. `REPOSITORIES` is the
 *  answer everywhere in production; the parameter exists so a caller that must
 *  stand somewhere else in for an origin — a scratch forge under test — can,
 *  without any other behaviour moving. */
export type ManagedRepositories = Readonly<
	Record<ManagedRepository, Readonly<{ origin: string; defaultBranch: string }>>
>;

/** The branch a repository is cloned from when the caller names none. */
export const managedDefaultBranch = (
	repository: ManagedRepository,
	repositories: ManagedRepositories = REPOSITORIES,
): string => repositories[repository].defaultBranch;
