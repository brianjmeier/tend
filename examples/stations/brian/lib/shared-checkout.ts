
import { lstat, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

import { messageOf } from "./errors";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { ensurePrivateDirectory, inside, isMissing } from "./private-state";

export type SharedCheckouts = {
	ready(repository: string): Promise<string | null>;
	warm(repository: string): Promise<void>;
	settled(): Promise<void>;
};

export type SharedCheckoutWorld = {
	root: string;
	runner: () => ManagedCommandRunner;
	repositories: ManagedRepositories;
	now: () => number;
	staleAfterMs?: number;
	log?: (line: string) => void;
};

export const STALE_AFTER_MS = 10 * 60_000;
const CLONE_TIMEOUT_MS = 20 * 60_000;
const FETCH_TIMEOUT_MS = 5 * 60_000;
const ROOT_ERROR = "The shared checkouts' root is not a private directory.";
const PATH_ERROR = "A shared checkout must sit under its root.";
const NEVER = Number.NEGATIVE_INFINITY;
const SOURCE = "shared-checkout";

const isDirectory = async (path: string): Promise<boolean> => {
	try {
		return (await lstat(path)).isDirectory();
	} catch (error) {
		if (isMissing(error)) return false;
		throw error;
	}
};

export const createSharedCheckouts = (world: SharedCheckoutWorld): SharedCheckouts => {
	const staleAfterMs = world.staleAfterMs ?? STALE_AFTER_MS;
	const log = world.log ?? ((line: string) => console.error(line));
	const base = resolve(world.root);
	const inFlight = new Map<string, Promise<void>>();
	const refreshedAt = new Map<string, number>();

	const repositoryOf = (name: string): ManagedRepository => {
		if (!isManagedRepository(name, world.repositories)) throw new Error(`No shared checkout of ${name}: it is not a managed repository.`);
		return name;
	};
	const pathOf = (repository: ManagedRepository): string => inside(base, join(base, repository), PATH_ERROR);
	const isStanding = (repository: ManagedRepository): Promise<boolean> => isDirectory(join(pathOf(repository), ".git"));
	const git = (argv: readonly string[], cwd: string, timeoutMs: number) => runChecked(world.runner(), ["git", ...argv], { cwd, timeoutMs, source: SOURCE });

	const clone = async (repository: ManagedRepository) => {
		const root = await ensurePrivateDirectory(base, ROOT_ERROR);
		const { origin, defaultBranch } = world.repositories[repository];
		const temporary = inside(root, join(root, `.${repository}.tmp`), PATH_ERROR);
		await rm(temporary, { recursive: true, force: true });
		try {
			await git(["clone", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", defaultBranch, origin, temporary], root, CLONE_TIMEOUT_MS);
			await rename(temporary, pathOf(repository));
		} finally {
			await rm(temporary, { recursive: true, force: true });
		}
	};

	const catchUp = async (repository: ManagedRepository) => {
		const path = pathOf(repository);
		await git(["fetch", "--no-tags", "origin", world.repositories[repository].defaultBranch], path, FETCH_TIMEOUT_MS);
		await git(["reset", "--hard", "FETCH_HEAD"], path, FETCH_TIMEOUT_MS);
	};

	const refresh = async (repository: ManagedRepository, standing: boolean) => {
		try {
			await (standing ? catchUp(repository) : clone(repository));
		} catch (error) {
			log(`[${SOURCE}] ${standing ? "Refreshing" : "Cloning"} ${repository} failed: ${messageOf(error)}`);
		}
	};

	const isDue = (repository: ManagedRepository): boolean =>
		!inFlight.has(repository) && world.now() - (refreshedAt.get(repository) ?? NEVER) >= staleAfterMs;

	const startRefresh = (repository: ManagedRepository, standing: boolean) => {
		refreshedAt.set(repository, world.now());
		inFlight.set(repository, refresh(repository, standing).finally(() => inFlight.delete(repository)));
	};

	return {
		ready: async (name) => {
			const repository = repositoryOf(name);
			const standing = await isStanding(repository);
			if (isDue(repository)) startRefresh(repository, standing);
			return standing ? pathOf(repository) : null;
		},
		warm: async (name) => {
			const repository = repositoryOf(name);
			if (isDue(repository) && (await isStanding(repository))) startRefresh(repository, true);
		},
		settled: async () => {
			await Promise.all([...inFlight.values()]);
		},
	};
};
