import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

import {
	runChecked,
	type ManagedCommandOptions,
	type ManagedCommandResult,
	type ManagedCommandRunner,
} from "./managed-command";
import {
	assertPrivateDirectory,
	inside as insideRoot,
	isMissing,
	readPrivateJson,
	stateRoot,
	UUID_SLOT,
	validNamespace,
	validSlot,
} from "./private-state";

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
		origin: "git@github.com:example-user/michiadas.git",
		defaultBranch: "main",
	}),
	tend: Object.freeze({
		origin: "git@github.com:example-user/tend.git",
		defaultBranch: "main",
	}),
});

export type ManagedRepository = keyof typeof REPOSITORIES;

/** Every repository Tend manages, in declaration order — the one list every
 *  enum, whitelist and decoder derives from. */
export const MANAGED_REPOSITORIES = Object.freeze(
	Object.keys(REPOSITORIES) as ManagedRepository[],
);

export const isManagedRepository = (value: unknown): value is ManagedRepository =>
	typeof value === "string" && Object.hasOwn(REPOSITORIES, value);

export type ManagedRepositoryFacts = { origin: string; defaultBranch: string };

/** Where a managed root clones each repository from. `REPOSITORIES` is the
 *  answer everywhere in production; the parameter exists so a caller that must
 *  stand somewhere else in for an origin — a scratch forge under test — can,
 *  without any other behaviour moving. */
export type ManagedRepositories = Readonly<
	Record<ManagedRepository, Readonly<ManagedRepositoryFacts>>
>;

export type WorkspaceCommandResult = ManagedCommandResult;
export type WorkspaceCommandOptions = ManagedCommandOptions;
export type WorkspaceCommandRunner = ManagedCommandRunner;

export type PreparedWorkspace = {
	slot: string;
	repository: ManagedRepository;
	branch: string;
	checkout: string;
	head: string;
	created: boolean;
};

export type WorkspaceCleanupAssessment = {
	slot: string;
	checkout: string;
	status: "clean" | "preserved" | "missing";
	reason: string;
};

export class WorkspacePreservedError extends Error {
	constructor(readonly assessment: WorkspaceCleanupAssessment) {
		super(`Clone retained: ${assessment.reason}`);
	}
}

export interface ManagedWorkspaces {
	prepare(input: {
		slot: string;
		repository: ManagedRepository;
		branch?: string;
		/**
		 * The branch whose standing spare may seed this checkout, and the one
		 * the root re-warms afterwards. A checkout on a short-lived branch — a
		 * pull request's head — names the repository's default branch here, so
		 * it claims the spare that is actually standing (the fetch of the real
		 * branch below is still the guarantee) and never strands a spare no
		 * later prepare will claim. Absent means the branch itself.
		 */
		spareBranch?: string;
		/** False disables speculative cloning after this requested checkout. */
		warmSpare?: boolean;
	}): Promise<PreparedWorkspace>;
	/** Removes only a checkout proved disposable; unique local work is retained. */
	remove(slot: string, options?: { discardLocalWork: true }): Promise<void>;
	inspectCleanup?(slot: string): Promise<WorkspaceCleanupAssessment>;
	/**
	 * The slots this managed root currently holds. It reads only the validated
	 * private root — never an arbitrary path — so reclamation can prove a clone
	 * is gone and an activation can find a rostered clone left behind.
	 */
	list(): Promise<string[]>;
	/**
	 * Await the background spare-cloning this root has in flight. Callers never
	 * need it — a spare that is not ready is simply not claimed — it is the
	 * seam tests and an orderly shutdown use to let the warm finish.
	 */
	settled?(): Promise<void>;
	/** Reclaim excess speculative clones without creating any checkout. */
	pruneSpares?(keep: 0 | 1): Promise<void>;
}

type Metadata = {
	version: 1;
	slot: string;
	repository: ManagedRepository;
	origin: string;
	branch: string;
	head: string;
};

/** The branch a repository is cloned from when the caller names none. */
export const managedDefaultBranch = (
	repository: ManagedRepository,
	repositories: ManagedRepositories = REPOSITORIES,
): string => repositories[repository].defaultBranch;

/**
 * One stable slot per seed: the seed hashed into the UUID shape every managed
 * root and roster demands. Contexts use it to key a workspace by the thing it
 * serves — a shared checkout, a pull request — so every session of the same
 * subject computes the same slot without a registry to keep honest.
 */
export const deterministicSlot = (seed: string): string => {
	const digest = createHash("sha256").update(seed).digest();
	const bytes = Uint8Array.from(digest.subarray(0, 16));
	bytes[6] = (bytes[6]! & 0x0f) | 0x80;
	bytes[8] = (bytes[8]! & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		hex.slice(12, 16),
		hex.slice(16, 20),
		hex.slice(20, 32),
	].join("-");
};

/**
 * One spare clone per root.
 *
 * The expensive part of a fresh workspace is the clone, so each root keeps one
 * standing spare total, made in the background after a
 * prepare revealed the demand. The next prepare claims it by an atomic rename —
 * which is also the whole race protocol: whoever renames first owns it, and a
 * loser simply pays for the ordinary clone it would have paid for anyway. A
 * claimed spare is brought forward to today's head with a fetch of the delta,
 * never handed over stale. Spare directories wear dot-names, so `list()` and
 * reclamation never see them.
 */
const spareStand = (repository: ManagedRepository, branch: string): string =>
	`.spare-${repository}-${createHash("sha256").update(branch).digest("hex").slice(0, 16)}`;

/** The background spare clones in flight, at most one per root.
 *  Module state on purpose: instances are created per call, the work is per
 *  disk, and two instances must not clone the same spare twice. */
const warming = new Map<string, Promise<void>>();

const HEAD = /^[0-9a-f]{40}$/;
const CONTROL = /[\u0000-\u0020\u007f]/;
const ROOT_ERROR = "The managed workspace root is not private owned state.";
const SLOT_ERROR = "The managed workspace is not owned state.";
const CLONE_TIMEOUT_MS = 20 * 60 * 1_000;

/** A rename refused because a directory already stands at the destination. */
const occupied = (error: unknown): boolean =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	(error.code === "ENOTEMPTY" || error.code === "EEXIST");

const ensureRoot = async (configuredRoot: string): Promise<string> => {
	const root = resolve(configuredRoot);
	await mkdir(root, { recursive: true, mode: 0o700 });
	return assertPrivateDirectory(root, ROOT_ERROR);
};

const inside = (root: string, candidate: string): string =>
	insideRoot(root, candidate, SLOT_ERROR);

const validBranch = (branch: string): string => {
	if (
		branch.length === 0 ||
		branch.length > 255 ||
		branch !== branch.trim() ||
		CONTROL.test(branch) ||
		branch.startsWith("-") ||
		branch.endsWith("/") ||
		branch.endsWith(".") ||
		branch.includes("..") ||
		branch.includes("@{") ||
		/[~^:?*\[\\]/.test(branch) ||
		branch.split("/").some((part) => part.length === 0 || part.startsWith(".") || part.endsWith(".lock"))
	) {
		throw new Error("The managed workspace branch is invalid.");
	}
	return branch;
};

/** One git command that must succeed; its stdout, or the shared refusal. */
const successful = (
	runner: WorkspaceCommandRunner,
	argv: readonly string[],
	options: WorkspaceCommandOptions,
): Promise<string> => runChecked(runner, argv, options);

const exactMetadata = (value: unknown, expected: Omit<Metadata, "head">): Metadata => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(SLOT_ERROR);
	}
	const record = value as Record<string, unknown>;
	if (
		Object.keys(record).sort().join(",") !==
			"branch,head,origin,repository,slot,version" ||
		record.version !== 1 ||
		record.slot !== expected.slot ||
		record.repository !== expected.repository ||
		record.origin !== expected.origin ||
		record.branch !== expected.branch ||
		typeof record.head !== "string" ||
		!HEAD.test(record.head)
	) {
		throw new Error(SLOT_ERROR);
	}
	return record as Metadata;
};

const readMetadataValue = async (path: string): Promise<unknown> => {
	const parsed = await readPrivateJson(path, {
		maxBytes: 4_096,
		stateError: SLOT_ERROR,
		shapeError: SLOT_ERROR,
	});
	if (parsed === undefined) throw new Error(SLOT_ERROR);
	return parsed;
};

const readMetadata = async (
	path: string,
	expected: Omit<Metadata, "head">,
): Promise<Metadata> => exactMetadata(await readMetadataValue(path), expected);

const readOwnedMetadata = async (
	path: string,
	slot: string,
	repositories: ManagedRepositories,
): Promise<Metadata> => {
	const value = await readMetadataValue(path);
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(SLOT_ERROR);
	}
	const record = value as Record<string, unknown>;
	const repositoryName =
		typeof record.repository === "string" && Object.hasOwn(repositories, record.repository)
			? record.repository as ManagedRepository
			: undefined;
	if (
		repositoryName === undefined ||
		typeof record.branch !== "string"
	) {
		throw new Error(SLOT_ERROR);
	}
	const repository = repositories[repositoryName];
	return exactMetadata(value, {
		version: 1,
		slot,
		repository: repositoryName,
		origin: repository.origin,
		branch: record.branch,
	});
};

const writeMetadata = async (path: string, metadata: Metadata): Promise<void> => {
	const handle = await open(
		path,
		constants.O_WRONLY |
			constants.O_CREAT |
			constants.O_EXCL |
			constants.O_NOFOLLOW,
		0o600,
	);
	try {
		await handle.writeFile(`${JSON.stringify(metadata)}\n`);
		await handle.sync();
	} finally {
		await handle.close();
	}
};

const assertCheckout = async (root: string, checkout: string): Promise<void> => {
	const canonical = await assertPrivateDirectory(checkout, SLOT_ERROR);
	inside(root, canonical);
	const git = await lstat(join(checkout, ".git"));
	if (git.isSymbolicLink() || !git.isDirectory()) throw new Error(SLOT_ERROR);
};

export const createManagedWorkspaces = ({
	namespace,
	root = stateRoot(process.env, validNamespace(namespace), "workspaces"),
	runner,
	repositories = REPOSITORIES,
}: {
	namespace: string;
	root?: string;
	runner: WorkspaceCommandRunner;
	repositories?: ManagedRepositories;
}): ManagedWorkspaces => {
	validNamespace(namespace);
	const loadExisting = async (
		ownedRoot: string,
		destination: string,
		expected: Omit<Metadata, "head">,
	): Promise<PreparedWorkspace> => {
		await assertPrivateDirectory(destination, SLOT_ERROR);
		const metadata = await readMetadata(join(destination, "metadata.json"), expected);
		const checkout = inside(ownedRoot, join(destination, "checkout"));
		await assertCheckout(ownedRoot, checkout);
		return {
			slot: metadata.slot,
			repository: metadata.repository,
			branch: metadata.branch,
			checkout,
			head: metadata.head,
			created: false,
		};
	};

	const cloneCommand = (origin: string, branch: string) =>
		[
			"git",
			"clone",
			"--depth",
			"1",
			"--single-branch",
			"--no-tags",
			"--filter=blob:none",
			"--branch",
			branch,
			origin,
			"checkout",
		] as const;

	/** A private temporary in the root, torn down unless the work published it
	 *  by renaming it away — `rm` with force is a no-op on a name that was
	 *  moved. Every clone, claim, and spare goes through here. */
	const withTemporary = async <T>(
		ownedRoot: string,
		prefix: string,
		work: (temporary: string) => Promise<T>,
	): Promise<T> => {
		const temporary = inside(ownedRoot, join(ownedRoot, `.${prefix}-${randomUUID()}.tmp`));
		try {
			return await work(temporary);
		} finally {
			await rm(temporary, { recursive: true, force: true });
		}
	};

	/** Clone into the temporary and leave a verified private checkout. */
	const cloneInto = async (
		ownedRoot: string,
		temporary: string,
		origin: string,
		branch: string,
	): Promise<void> => {
		await mkdir(temporary, { mode: 0o700 });
		await successful(runner, cloneCommand(origin, branch), {
			cwd: temporary,
			timeoutMs: CLONE_TIMEOUT_MS,
		});
		const checkout = inside(ownedRoot, join(temporary, "checkout"));
		await chmod(checkout, 0o700);
		await assertCheckout(ownedRoot, checkout);
	};

	/** The one publish path: prove the checkout answers for the expected
	 *  origin, stamp the slot's metadata, and move it into place whole. */
	const publishCheckout = async (
		ownedRoot: string,
		temporary: string,
		destination: string,
		expected: Omit<Metadata, "head">,
	): Promise<PreparedWorkspace> => {
		const checkout = inside(ownedRoot, join(temporary, "checkout"));
		const remote = await successful(runner, ["git", "remote", "get-url", "origin"], {
			cwd: checkout,
		});
		if (remote.trim() !== expected.origin) {
			throw new Error("The managed checkout has the wrong origin.");
		}
		const revision = await successful(runner, ["git", "rev-parse", "HEAD"], {
			cwd: checkout,
		});
		const head = revision.trim().toLowerCase();
		if (!HEAD.test(head)) throw new Error("Git returned an invalid managed revision.");
		await writeMetadata(join(temporary, "metadata.json"), { ...expected, head });
		try {
			await rename(temporary, destination);
		} catch (error) {
			/* Another prepare published this slot first. Its checkout is the one
			   in use — answer it, the temporary is swept behind us — instead of
			   failing a caller whose discard would delete the winner's checkout
			   out from under a session already standing in it. */
			if (!occupied(error)) throw error;
			return loadExisting(ownedRoot, destination, expected);
		}
		return {
			slot: expected.slot,
			repository: expected.repository,
			branch: expected.branch,
			checkout: join(destination, "checkout"),
			head,
			created: true,
		};
	};

	const trimSpares = async (ownedRoot: string, keep: number): Promise<string[]> => {
		const entries = (await readdir(ownedRoot)).filter((name) => /^\.spare-[a-z0-9-]+-[a-f0-9]{16}$/.test(name)).sort();
		for (const name of entries.slice(keep)) {
			const path = inside(ownedRoot, join(ownedRoot, name));
			await assertPrivateDirectory(path, SLOT_ERROR);
			await rm(path, { recursive: true, force: true });
		}
		return entries.slice(0, keep);
	};

	/** Clone the next spare in the background, at most one for the entire root.
	 * Repository and branch choose its contents, never the number of spares. A warm that fails costs nothing: the next prepare simply pays
	 *  for its own clone, which is exactly today's behavior. */
	const warm = (
		ownedRoot: string,
		repositoryName: ManagedRepository,
		branch: string,
	): void => {
		/* Keyed by the configured root, not the canonical one, so `settled`
		   can build the same prefix without touching the filesystem. */
		const key = `${resolve(root)}|spare`;
		if (warming.has(key)) return;
		const stand = inside(ownedRoot, join(ownedRoot, spareStand(repositoryName, branch)));
		const operation = (async () => {
			// Sharing one budget across repositories/branches also reclaims old per-branch spares.
			if ((await trimSpares(ownedRoot, 1)).length > 0) return;
			await withTemporary(ownedRoot, "spare", async (temporary) => {
				await cloneInto(ownedRoot, temporary, repositories[repositoryName].origin, branch);
				await rename(temporary, stand);
			});
		})();
		warming.set(
			key,
			operation
				.catch(() => undefined)
				.finally(() => {
					warming.delete(key);
				}),
		);
	};

	/** Take the standing spare, if one stands. The rename is the whole claim:
	 *  it either moves the complete spare into this prepare's private name or
	 *  throws ENOENT, so two racing prepares can never share one. A claimed
	 *  spare is brought forward to today's head — a fetch of the delta, not
	 *  the clone it replaces — and anything wrong discards it and answers
	 *  `undefined`: the fallback is the ordinary clone, so a spare can only
	 *  ever save time. */
	const claimSpare = (
		ownedRoot: string,
		expected: Omit<Metadata, "head">,
		destination: string,
		spareBranch: string,
	): Promise<PreparedWorkspace | undefined> =>
		withTemporary(ownedRoot, expected.slot, async (temporary) => {
			const stand = inside(
				ownedRoot,
				join(ownedRoot, spareStand(expected.repository, spareBranch)),
			);
			try {
				await rename(stand, temporary);
			} catch {
				/* No spare stands, or someone else took it first. */
				return undefined;
			}
			const checkout = inside(ownedRoot, join(temporary, "checkout"));
			await assertCheckout(ownedRoot, checkout);
			/* No branch check: the stand's own name encodes the branch it was
			   cloned from, and the fetch of exactly `expected.branch` below is
			   the guarantee — which is also why a spare of the default branch
			   may seed a checkout of another. */
			await successful(runner, ["git", "fetch", "--depth", "1", "origin", expected.branch], {
				cwd: checkout,
				timeoutMs: CLONE_TIMEOUT_MS,
			});
			await successful(runner, ["git", "reset", "--hard", "FETCH_HEAD"], {
				cwd: checkout,
			});
			if (spareBranch !== expected.branch) {
				/* The tree already sits at the fetched head; this only makes the
				   checkout wear the expected branch's own name, so a session
				   reading `git status` is never told it is on the spare's. */
				await successful(runner, ["git", "checkout", "-B", expected.branch], {
					cwd: checkout,
				});
			}
			return publishCheckout(ownedRoot, temporary, destination, expected);
			/* Whatever went wrong — a bad checkout, an unreachable origin, a
			   failed fetch — the spare is already swept and the ordinary clone
			   below answers instead, with its own honest error if the world is
			   truly broken. Nothing is reported here on purpose. */
		}).catch(() => undefined);

	const prepare: ManagedWorkspaces["prepare"] = async (input) => {
		const ownedRoot = await ensureRoot(root);
		await trimSpares(ownedRoot, input.warmSpare === false ? 0 : 1);
		const repository = repositories[input.repository];
		if (repository === undefined) throw new Error("The managed workspace repository is invalid.");
		const slot = validSlot(input.slot);
		const branch = validBranch(input.branch ?? repository.defaultBranch);
		const spareBranch = validBranch(input.spareBranch ?? branch);
		const expected = {
			version: 1 as const,
			slot,
			repository: input.repository,
			origin: repository.origin,
			branch,
		};
		const destination = inside(ownedRoot, join(ownedRoot, slot));
		try {
			await lstat(destination);
			return loadExisting(ownedRoot, destination, expected);
		} catch (error) {
			if (!isMissing(error)) throw error;
		}

		const claimed = await claimSpare(ownedRoot, expected, destination, spareBranch);
		const prepared =
			claimed ??
			(await withTemporary(ownedRoot, slot, async (temporary) => {
				await cloneInto(ownedRoot, temporary, repository.origin, branch);
				return publishCheckout(ownedRoot, temporary, destination, expected);
			}));
		/* Whoever paid — the spare or this clone — the next prepare should not
		   have to. The spare branch is what stands back up, so a one-off branch
		   never leaves an orphaned spare behind. */
		if (input.warmSpare !== false) warm(ownedRoot, input.repository, spareBranch);
		return prepared;
	};

	const inspectCleanup = async (slotInput: string): Promise<WorkspaceCleanupAssessment> => {
		const ownedRoot = await ensureRoot(root);
		const slot = validSlot(slotInput);
		const destination = inside(ownedRoot, join(ownedRoot, slot));
		const checkout = join(destination, "checkout");
		const result = (status: WorkspaceCleanupAssessment["status"], reason: string): WorkspaceCleanupAssessment => ({ slot, checkout, status, reason });
		try {
			const info = await lstat(destination);
			if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
		} catch (error) {
			if (isMissing(error)) return result("missing", "Already removed.");
			throw error;
		}
		const metadata = await readOwnedMetadata(join(destination, "metadata.json"), slot, repositories);
		await assertCheckout(ownedRoot, checkout);
		if ((await readdir(destination)).some((name) => name !== "checkout" && name !== "metadata.json")) {
			return result("preserved", "The clone directory contains additional files outside the checkout.");
		}
		const options = { cwd: checkout, source: "workers.clone-cleanup" };
		try {
			const origin = (await successful(runner, ["git", "remote", "get-url", "origin"], options)).trim();
			if (origin !== metadata.origin) return result("preserved", "The checkout origin no longer matches its recorded repository.");
			const status = await successful(runner, ["git", "status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"], options);
			if (status !== "") return result("preserved", "The checkout contains changed, untracked, or ignored files.");
			/* Include stash and reflog-only commits: reset/abandoned work must not
			   disappear just because HEAD itself has been pushed. */
			const local = await successful(runner, ["git", "rev-list", "--max-count=1", "--all", "--reflog", "HEAD", "--not", "--remotes=origin"], options);
			if (local.trim() !== "") return result("preserved", "Local commits or stashes are not covered by the recorded origin refs.");
			return result("clean", "No local file changes or commits outside the recorded origin refs.");
		} catch (error) {
			return result("preserved", `Could not verify the checkout: ${error instanceof Error ? error.message : String(error)}`);
		}
	};

	return {
		prepare,
		inspectCleanup,
		settled: async () => {
			const prefix = `${resolve(root)}|`;
			await Promise.all(
				[...warming.entries()]
					.filter(([key]) => key.startsWith(prefix))
					.map(([, standing]) => standing),
			);
		},
		pruneSpares: async (keep) => {
			await trimSpares(await ensureRoot(root), keep);
		},
		list: async () => {
			const ownedRoot = await ensureRoot(root);
			const found = await readdir(ownedRoot, { withFileTypes: true });
			return found
				.filter((entry) => entry.isDirectory() && UUID_SLOT.test(entry.name))
				.map((entry) => entry.name);
		},
		remove: async (slotInput, options) => {
			const ownedRoot = await ensureRoot(root);
			const slot = validSlot(slotInput);
			const destination = inside(ownedRoot, join(ownedRoot, slot));
			let info;
			try {
				info = await lstat(destination);
			} catch (error) {
				if (isMissing(error)) return;
				throw error;
			}
			if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
			if (options?.discardLocalWork) {
				await readOwnedMetadata(join(destination, "metadata.json"), slot, repositories);
				await assertCheckout(ownedRoot, join(destination, "checkout"));
			} else {
				const assessment = await inspectCleanup(slot);
				if (assessment.status === "missing") return;
				if (assessment.status !== "clean") throw new WorkspacePreservedError(assessment);
			}
			const quarantine = inside(ownedRoot, join(ownedRoot, `.${slot}-${randomUUID()}.remove`));
			await rename(destination, quarantine);
			await rm(quarantine, { recursive: true, force: true });
		},
	};
};
