/* A managed root: one private directory per namespace where every checkout
   Tend provisions lives in a slot — prepared from a clone or a standing
   spare, inspected before it is reclaimed, removed only when proved
   disposable. The catalogue (managed-repositories.ts), a slot's record
   (workspace-metadata.ts), the publish path (workspace-checkout.ts) and the
   spare protocol (workspace-spares.ts) are re-exported or reached from here. */
import { createHash, randomUUID } from "node:crypto";
import { readdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { CLONE_RETENTION, couldNotVerify, type CloneRetention } from "./clone-retention";
import { dropServiceData, stopServicesIn } from "./clone-services";
import { runChecked, type ManagedCommandOptions, type ManagedCommandRunner } from "./managed-command";
import type { ManagedRepositories, ManagedRepository } from "./managed-repositories";
import { ensurePrivateDirectory, stateRoot, UUID_SLOT, validNamespace, validSlot } from "./private-state";
import { cloneInto, loadExisting, publishCheckout, withTemporary, type ManagedRoot, type PreparedWorkspace } from "./workspace-checkout";
import { assertCheckout, inside, readOwnedMetadata, SLOT_ERROR, standingAt, type SlotIdentity } from "./workspace-metadata";
import { claimSpare, trimSpares, warmSpare } from "./workspace-spares";

export {
	githubNameOf,
	isManagedRepository,
	managedDefaultBranch,
	managedRepositoryOf,
	type ManagedRepositories,
	type ManagedRepository,
} from "./managed-repositories";
export type { PreparedWorkspace } from "./workspace-checkout";

export type WorkspaceCleanupAssessment = {
	slot: string;
	checkout: string;
	status: "clean" | "preserved" | "missing";
	reason: string;
	/** The reason as a row prints it (R7, lib/clone-retention.ts). */
	fragment: string;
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
	/** Bytes the slot holds on disk, build output included. */
	size?(slot: string): Promise<number>;
	/** Stop the Docker containers that mount something inside the slot;
	 *  answers the projects whose volumes and network are left to this
	 *  slot alone (`lib/clone-services.ts`). */
	stopServices?(slot: string): Promise<string[]>;
	/** Drop the volumes and network the named projects left behind. */
	dropServiceData?(projects: readonly string[]): Promise<void>;
	/**
	 * The slots this managed root currently holds. It reads only the validated
	 * private root — never an arbitrary path — so reclamation can prove a clone
	 * is gone and an activation can find a rostered clone left behind.
	 */
	list(): Promise<string[]>;
	/** Reclaim excess speculative clones without creating any checkout. */
	pruneSpares?(keep: 0 | 1): Promise<void>;
	/** Stand a spare of the repository's default branch in the background,
	 *  so the next prepare claims instead of cloning. */
	warm?(repository: ManagedRepository): Promise<void>;
}

/**
 * One stable slot per seed: the seed hashed into the UUID shape every managed
 * root and roster demands. Stations use it to key a workspace by the thing it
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

const CONTROL = /[\u0000-\u0020\u007f]/;
const ROOT_ERROR = "The managed workspace root is not private owned state.";

/** Ignored directories a checkout rebuilds on its own: dependencies,
 *  caches and build output. Any other ignored file — a local `.env` — is
 *  work the clone alone holds. */
const REBUILDABLE = new Set([
	"node_modules", ".cache", "dist", "build", "out", "target", "coverage",
	".turbo", ".next", ".nuxt", ".svelte-kit", ".vite", ".parcel-cache",
	".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
	".direnv", ".gradle", ".tox",
]);
const isRebuildable = (path: string): boolean =>
	path.split("/").some((segment) => REBUILDABLE.has(segment)) || path.endsWith(".DS_Store") || path.endsWith(".tsbuildinfo");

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

export const createManagedWorkspaces = ({
	namespace,
	root = stateRoot(process.env, validNamespace(namespace), "workspaces"),
	runner,
	repositories,
}: {
	namespace: string;
	root?: string;
	runner: ManagedCommandRunner;
	repositories: ManagedRepositories;
}): ManagedWorkspaces => {
	validNamespace(namespace);
	const configured = resolve(root);
	const git = (argv: readonly string[], options: ManagedCommandOptions): Promise<string> =>
		runChecked(runner, ["git", ...argv], options);
	/** The root proved private on this call — created if it was missing. */
	const ownedRoot = async (): Promise<ManagedRoot> => ({
		path: await ensurePrivateDirectory(root, ROOT_ERROR),
		configured,
		git,
	});

	const prepare: ManagedWorkspaces["prepare"] = async (input) => {
		const owned = await ownedRoot();
		await trimSpares(owned, input.warmSpare === false ? 0 : 1);
		const repository = repositories[input.repository];
		if (repository === undefined) throw new Error("The managed workspace repository is invalid.");
		const slot = validSlot(input.slot);
		const branch = validBranch(input.branch ?? repository.defaultBranch);
		const spareBranch = validBranch(input.spareBranch ?? branch);
		const expected: SlotIdentity = {
			version: 1,
			slot,
			repository: input.repository,
			origin: repository.origin,
			branch,
		};
		const destination = inside(owned.path, join(owned.path, slot));
		if ((await standingAt(destination)) !== undefined) {
			return loadExisting(owned, destination, expected);
		}

		const claimed = await claimSpare(owned, expected, destination, spareBranch);
		const prepared =
			claimed?.prepared ??
			(await withTemporary(owned, slot, async (temporary) => {
				await cloneInto(owned, temporary, repository.origin, branch);
				return publishCheckout(owned, temporary, destination, expected);
			}));
		/* Whoever paid — the spare or this clone — the next prepare should not
		   have to. The spare branch is what stands back up, so a one-off branch
		   never leaves an orphaned spare behind. */
		if (input.warmSpare !== false) void warmSpare(owned, input.repository, repository.origin, spareBranch);
		return prepared;
	};

	const inspectCleanup = async (slotInput: string): Promise<WorkspaceCleanupAssessment> => {
		const owned = await ownedRoot();
		const slot = validSlot(slotInput);
		const destination = inside(owned.path, join(owned.path, slot));
		const checkout = join(destination, "checkout");
		const assessed = (status: WorkspaceCleanupAssessment["status"], why: CloneRetention): WorkspaceCleanupAssessment => ({ slot, checkout, status, reason: why.sentence, fragment: why.fragment });
		const info = await standingAt(destination);
		if (info === undefined) return assessed("missing", CLONE_RETENTION.removed);
		if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
		const metadata = await readOwnedMetadata(join(destination, "metadata.json"), slot, repositories);
		await assertCheckout(owned.path, checkout);
		if ((await readdir(destination)).some((name) => name !== "checkout" && name !== "metadata.json")) {
			return assessed("preserved", CLONE_RETENTION.extraFiles);
		}
		const options = { cwd: checkout, source: "workers.clone-cleanup" };
		try {
			const origin = (await git(["remote", "get-url", "origin"], options)).trim();
			if (origin !== metadata.origin) return assessed("preserved", CLONE_RETENTION.originChanged);
			const status = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching"], options);
			const paths = status.split("\0").filter((line) => line.length > 0);
			if (paths.some((line) => !line.startsWith("!! "))) return assessed("preserved", CLONE_RETENTION.dirty);
			if (paths.some((line) => !isRebuildable(line.slice(3)))) return assessed("preserved", CLONE_RETENTION.ignoredLocalFiles);
			/* `--all` holds the stash; a commit only the reflog reaches is one
			   the checkout itself already let go of. */
			const local = await git(["rev-list", "--max-count=1", "--all", "HEAD", "--not", "--remotes=origin"], options);
			if (local.trim() !== "") return assessed("preserved", CLONE_RETENTION.localCommits);
			return assessed("clean", CLONE_RETENTION.clean);
		} catch (error) {
			return assessed("preserved", couldNotVerify(error instanceof Error ? error.message : String(error)));
		}
	};

	const size = async (slotInput: string): Promise<number> => {
		const owned = await ownedRoot();
		const destination = inside(owned.path, join(owned.path, validSlot(slotInput)));
		const usage = await runChecked(runner, ["du", "-sk", destination], { cwd: owned.path, timeoutMs: 5_000, source: "workers.clone-size" });
		return Number.parseInt(usage, 10) * 1024;
	};

	const stopServices = async (slotInput: string): Promise<string[]> => {
		if (!UUID_SLOT.test(slotInput)) return [];
		const owned = await ownedRoot();
		return (await stopServicesIn(runner, inside(owned.path, join(owned.path, validSlot(slotInput))), homedir())).dataOf;
	};

	return {
		prepare,
		inspectCleanup,
		size,
		stopServices,
		dropServiceData: (projects) => dropServiceData(runner, projects),
		pruneSpares: async (keep) => {
			await trimSpares(await ownedRoot(), keep);
		},
		warm: async (name) => {
			const repository = repositories[name];
			if (repository === undefined) throw new Error("The managed workspace repository is invalid.");
			void warmSpare(await ownedRoot(), name, repository.origin, repository.defaultBranch);
		},
		list: async () => {
			const owned = await ownedRoot();
			const found = await readdir(owned.path, { withFileTypes: true });
			return found
				.filter((entry) => entry.isDirectory() && UUID_SLOT.test(entry.name))
				.map((entry) => entry.name);
		},
		remove: async (slotInput, options) => {
			const owned = await ownedRoot();
			const slot = validSlot(slotInput);
			const destination = inside(owned.path, join(owned.path, slot));
			const info = await standingAt(destination);
			if (info === undefined) return;
			if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
			if (options?.discardLocalWork) {
				await readOwnedMetadata(join(destination, "metadata.json"), slot, repositories);
				await assertCheckout(owned.path, join(destination, "checkout"));
			} else {
				const assessment = await inspectCleanup(slot);
				if (assessment.status === "missing") return;
				if (assessment.status !== "clean") throw new WorkspacePreservedError(assessment);
			}
			const quarantine = inside(owned.path, join(owned.path, `.${slot}-${randomUUID()}.remove`));
			await rename(destination, quarantine);
			await rm(quarantine, { recursive: true, force: true });
		},
	};
};
