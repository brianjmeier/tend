import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";

import { CLONE_RETENTION, couldNotVerify, ignoredLocalFile, type CloneRetention } from "./clone-retention";
import { dropServiceData, stopServicesIn } from "./clone-services";
import { runChecked, type ManagedCommandOptions, type ManagedCommandRunner, type ManagedCommandHost } from "./managed-command";
import type { ManagedRepositories, ManagedRepository } from "./managed-repositories";
import { UUID_SLOT, validNamespace, validSlot } from "./private-state";
import { cloneInto, loadExisting, publishCheckout, withTemporary, type ManagedRoot, type PreparedWorkspace } from "./workspace-checkout";
import { inside, SLOT_ERROR, type SlotIdentity } from "./workspace-metadata";
import { createWorkspaceSpares, type WorkspaceBackgroundOutcome } from "./workspace-spares";
import type { WorkspaceStorage } from "./workspace-storage";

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
	fragment: string;
};

export class WorkspacePreservedError extends Error {
	constructor(readonly assessment: WorkspaceCleanupAssessment) {
		super(`Clone retained: ${assessment.reason}`);
	}
}

export class WorkspaceGitContentError extends Error {
	readonly code = "WORKSPACE_GIT_CONTENT";
	constructor(error: Error) { super(error.message, { cause: error }); }
}

export interface ManagedWorkspaces {
	prepare(input: {
		slot: string;
		repository: ManagedRepository;
		branch?: string;
		spareBranch?: string;
		warmSpare?: boolean;
	}): Promise<PreparedWorkspace>;
	remove(slot: string, options?: { discardLocalWork: true }): Promise<void>;
	inspectCleanup?(slot: string): Promise<WorkspaceCleanupAssessment>;
	stopServices?(slot: string): Promise<string[]>;
	dropServiceData?(projects: readonly string[]): Promise<void>;
	list(): Promise<string[]>;
	pruneSpares?(keep: 0 | 1): Promise<void>;
	warm?(repository: ManagedRepository): Promise<void>;
}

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

export const isStationSlot = (slot: string): boolean => UUID_SLOT.test(slot) && slot[14] === "8";

const CONTROL = /[\u0000-\u0020\u007f]/;
const ABANDONED_AFTER_MS = 60 * 60 * 1_000;
const ROOT_ERROR = "The managed workspace root is not private owned state.";

export const repositoryOfCheckout = async (
	storage: Pick<WorkspaceStorage, "readOwnedMetadata">,
	repositories: ManagedRepositories,
	checkout: string,
): Promise<ManagedRepository | undefined> => {
	if (basename(checkout) !== "checkout") return undefined;
	try {
		const metadata = await storage.readOwnedMetadata(join(dirname(checkout), "metadata.json"), basename(dirname(checkout)), repositories);
		return metadata.repository;
	} catch {
		return undefined;
	}
};

const REBUILDABLE = new Set([
	"node_modules", ".cache", "dist", "build", "out", "target", "coverage",
	".turbo", ".next", ".nuxt", ".svelte-kit", ".vite", ".parcel-cache",
	".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
	".direnv", ".gradle", ".tox", "generated", "bin",
]);
const TOOL_STATE = [["supabase", ".temp"], ["supabase", ".branches"], [".pi", "npm"]] as const;
const holdsToolState = (segments: readonly string[]): boolean =>
	TOOL_STATE.some(([parent, child]) => segments.some((segment, at) => segment === parent && segments[at + 1] === child));
const isRebuildable = (path: string, written: ReadonlySet<string>): boolean => {
	const segments = path.split("/").filter((segment) => segment !== "");
	return written.has(path) || segments.some((segment) => REBUILDABLE.has(segment)) || holdsToolState(segments) || path.endsWith(".DS_Store") || path.endsWith(".tsbuildinfo");
};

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
	root,
	home,
	runner,
	repositories,
	storage,
	host,
	report,
}: {
	namespace: string;
	root: string;
	home: string;
	runner: ManagedCommandRunner;
	repositories: ManagedRepositories;
	storage: WorkspaceStorage;
	host: ManagedCommandHost;
	report(outcome: WorkspaceBackgroundOutcome): void;
}): ManagedWorkspaces => {
	validNamespace(namespace);
	const git = async (argv: readonly string[], options: ManagedCommandOptions): Promise<string> => {
		const reaping: Promise<void>[] = [];
		let invalidContent = false;
		const checked: ManagedCommandRunner = { run: async (command, commandOptions) => {
			const result = await runner.run(command, commandOptions);
			const detail = result.stderr.trim();
			const originProbe = argv.join(" ") === "remote get-url origin";
			const revisionProbe = argv.join(" ") === "rev-parse HEAD";
			invalidContent = (originProbe || revisionProbe) && (
				(result.exitCode === 128 && detail.startsWith("fatal: not a git repository")) ||
				(originProbe && result.exitCode === 2 && detail === "error: No such remote 'origin'") ||
				(revisionProbe && result.exitCode === 128 && detail.startsWith("fatal: ambiguous argument 'HEAD': unknown revision or path"))
			);
			return result;
		} };
		const [result] = await Promise.allSettled([runChecked(checked, ["git", ...argv], {
			...options,
			onReaped: reaped => { reaping.push(reaped); options.onReaped?.(reaped); },
		})]);
		const joined = await Promise.allSettled(reaping);
		const failures = joined.flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : []);
		if (failures.length > 0) {
			if (result.status === "rejected") failures.unshift(result.reason);
			throw new AggregateError(failures, "Workspace git process reaping failed.");
		}
		if (result.status === "rejected") {
			if (invalidContent && result.reason instanceof Error) throw new WorkspaceGitContentError(result.reason);
			throw result.reason;
		}
		return result.value;
	};
	const ownedRoot = async (): Promise<ManagedRoot> => ({
		path: await storage.ensurePrivateDirectory(root, ROOT_ERROR),
		storage,
		git,
	});
	const spares = createWorkspaceSpares({ host, report, ownedRoot });

	const prepare: ManagedWorkspaces["prepare"] = async (input) => {
		const owned = await ownedRoot();
		if (input.warmSpare === false) await spares.trim(owned, 0);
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
		if ((await storage.standingAt(destination)) !== undefined) {
			return loadExisting(owned, destination, expected);
		}

		const claimed = await spares.claim(owned, expected, destination, spareBranch);
		const prepared =
			claimed ??
			(await withTemporary(owned, slot, async (temporary) => {
				await cloneInto(owned, temporary, repository.origin, branch);
				return publishCheckout(owned, temporary, destination, expected);
			}));
		if (claimed?.created && spareBranch === branch) spares.fetch(owned, prepared);
		if (input.warmSpare !== false) spares.warm(input.repository, repository.origin, spareBranch);
		return prepared;
	};

	const inspectCleanup = async (slotInput: string): Promise<WorkspaceCleanupAssessment> => {
		const owned = await ownedRoot();
		const slot = validSlot(slotInput);
		const destination = inside(owned.path, join(owned.path, slot));
		const checkout = join(destination, "checkout");
		const assessed = (status: WorkspaceCleanupAssessment["status"], why: CloneRetention): WorkspaceCleanupAssessment => ({ slot, checkout, status, reason: why.sentence, fragment: why.fragment });
		const info = await storage.standingAt(destination);
		if (info === undefined) return assessed("missing", CLONE_RETENTION.removed);
		if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
		const options = { cwd: checkout, source: "workers.clone-cleanup" };
		try {
			const ownership = await storage.verifyOwnedClone(owned.path, destination, slot, repositories);
			if ("kept" in ownership) return assessed("preserved", ownership.kept);
			const metadata = ownership.owned;
			if ((await storage.names(destination)).some((name) => name !== "checkout" && name !== "metadata.json")) {
				return assessed("preserved", CLONE_RETENTION.extraFiles);
			}
			const origin = (await git(["remote", "get-url", "origin"], options)).trim();
			if (origin !== metadata.origin) return assessed("preserved", CLONE_RETENTION.originChanged);
			const status = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching"], options);
			const paths = status.split("\0").filter((line) => line.length > 0);
			if (paths.some((line) => !line.startsWith("!! "))) return assessed("preserved", CLONE_RETENTION.dirty);
			const written = new Set(metadata.written ?? []);
			const kept = paths.map((line) => line.slice(3)).find((path) => !isRebuildable(path, written));
			if (kept !== undefined) return assessed("preserved", ignoredLocalFile(kept));
			const local = await git(["rev-list", "--max-count=1", "--all", "HEAD", "--not", "--remotes=origin"], options);
			if (local.trim() !== "") return assessed("preserved", CLONE_RETENTION.localCommits);
			return assessed("clean", CLONE_RETENTION.clean);
		} catch (error) {
			return assessed("preserved", couldNotVerify(error instanceof Error ? error.message : String(error)));
		}
	};

	const stopServices = async (slotInput: string): Promise<string[]> => {
		if (!UUID_SLOT.test(slotInput)) return [];
		const owned = await ownedRoot();
		return (await stopServicesIn(runner, inside(owned.path, join(owned.path, validSlot(slotInput))), home)).dataOf;
	};

	return {
		prepare,
		inspectCleanup,
		stopServices,
		dropServiceData: (projects) => dropServiceData(runner, projects),
		pruneSpares: async (keep) => {
			const owned = await ownedRoot();
			await spares.trim(owned, keep);
			await spares.sweep(owned, ABANDONED_AFTER_MS);
		},
		warm: async (name) => {
			const repository = repositories[name];
			if (repository === undefined) throw new Error("The managed workspace repository is invalid.");
			spares.warm(name, repository.origin, repository.defaultBranch);
		},
		list: async () => {
			const owned = await ownedRoot();
			return (await storage.directories(owned.path)).filter(name => UUID_SLOT.test(name));
		},
		remove: async (slotInput, options) => {
			const owned = await ownedRoot();
			const slot = validSlot(slotInput);
			const destination = inside(owned.path, join(owned.path, slot));
			const info = await storage.standingAt(destination);
			if (info === undefined) return;
			if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(SLOT_ERROR);
			if (options?.discardLocalWork) {
				await storage.readOwnedMetadata(join(destination, "metadata.json"), slot, repositories);
				await storage.assertCheckout(owned.path, join(destination, "checkout"));
			} else {
				const assessment = await inspectCleanup(slot);
				if (assessment.status === "missing") return;
				if (assessment.status !== "clean") throw new WorkspacePreservedError(assessment);
			}
			const quarantine = inside(owned.path, storage.temporary(owned.path, `${slot}-remove`));
			await storage.move(destination, quarantine);
			await storage.remove(quarantine);
		},
	};
};
