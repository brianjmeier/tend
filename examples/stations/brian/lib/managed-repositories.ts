import { SettingsRefusal } from "tend";

export type ManagedRepositories = Readonly<
	Record<string, Readonly<{ origin: string; defaultBranch: string }>>
>;

export type ManagedRepository = string;

export const repositoriesOf = (entries: readonly string[]): ManagedRepositories =>
	Object.freeze(
		Object.fromEntries(
			entries.map((entry) => {
				const name = entry.slice(entry.lastIndexOf("/") + 1);
				return [name, Object.freeze({ origin: `git@github.com:${entry}.git`, defaultBranch: "main" })];
			}),
		),
	);

export const isManagedRepository = (
	value: unknown,
	catalog: ManagedRepositories,
): value is ManagedRepository =>
	typeof value === "string" && Object.hasOwn(catalog, value);

export const managedRepositoryOf = (
	value: string,
	where: string,
	catalog: ManagedRepositories,
): ManagedRepository => {
	if (!isManagedRepository(value, catalog)) {
		throw new SettingsRefusal(`${where} must be one of: ${Object.keys(catalog).join(", ")}.`);
	}
	return value;
};

export const githubNameOf = (
	repository: ManagedRepository,
	catalog: ManagedRepositories,
): string => {
	const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(catalog[repository].origin);
	if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${repository}.`);
	return `${match[1]}/${match[2]}`;
};

export const managedDefaultBranch = (
	repository: ManagedRepository,
	catalog: ManagedRepositories,
): string => catalog[repository].defaultBranch;
