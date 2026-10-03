import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ManagedCommandHost } from "./managed-command";
import type { ManagedRepository } from "./managed-repositories";
import { isMissing } from "./private-state";
import { CLONE_TIMEOUT_MS, cloneInto, publishCheckout, withTemporary, type ManagedRoot, type PreparedWorkspace } from "./workspace-checkout";
import { inside, SLOT_ERROR, type SlotIdentity } from "./workspace-metadata";

const spareStand = (repository: ManagedRepository, branch: string): string =>
	`.spare-${repository}-${createHash("sha256").update(branch).digest("hex").slice(0, 16)}`;
const SPARE_STAND = /^\.spare-[a-z0-9-]+-[a-f0-9]{16}$/;
const trackingRef = (branch: string): string => `refs/remotes/origin/${branch}`;
const branchRefspec = (branch: string): string => `+refs/heads/${branch}:${trackingRef(branch)}`;

export type WorkspaceBackgroundWork =
	| { kind: "warm"; repository: ManagedRepository; branch: string }
	| { kind: "fetch"; workspace: PreparedWorkspace };
export type WorkspaceBackgroundOutcome = { work: WorkspaceBackgroundWork } & (
	| { status: "ready" | "skipped" }
	| { status: "failed" | "cancelled"; error: unknown }
);

type WarmRequest = { repository: ManagedRepository; origin: string; branch: string };
export const createWorkspaceSpares = ({ host, report, ownedRoot }: {
	host: ManagedCommandHost;
	ownedRoot(): Promise<ManagedRoot>;
	report(outcome: WorkspaceBackgroundOutcome): void;
}) => {
	let publishing = Promise.resolve();
	let warming: Promise<void> | undefined;
	let queued: WarmRequest | undefined;
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const result = publishing.then(work);
		publishing = result.then(() => undefined, () => undefined);
		return result;
	};
	const checkActive = (signal: AbortSignal): void => {
		if (signal.aborted) throw new Error("Workspace background work was cancelled.");
	};
	const managed = (work: WorkspaceBackgroundWork, perform: (signal: AbortSignal) => Promise<"ready" | "skipped">): Promise<void> => {
		const controller = new AbortController();
		let cancelled = false;
		const operation = host.manage(() => {
			let settled = false;
			const result = Promise.resolve().then(() => perform(controller.signal)).finally(() => { settled = true; });
			return {
				result,
				teardown: async () => {
					if (!settled) { cancelled = true; controller.abort(); }
					await Promise.allSettled([result]);
				},
			};
		});
		return operation.then(
			(status) => report({ work, status }),
			(error) => report({ work, status: cancelled ? "cancelled" : "failed", error }),
		);
	};
	const boundedRoot = (root: ManagedRoot, signal: AbortSignal, source: string): ManagedRoot => ({
		...root,
		git: async (argv, options) => {
			checkActive(signal);
			const result = await root.git(argv, { ...options, signal, source });
			checkActive(signal);
			return result;
		},
	});
	const names = async (root: ManagedRoot): Promise<string[]> => (await root.storage.names(root.path)).filter(name => SPARE_STAND.test(name)).sort();

	const trim = async (root: ManagedRoot, keep: number): Promise<void> => {
		const retired: string[] = [];
		await exclusive(async () => {
			for (const name of (await names(root)).slice(keep)) {
				const stand = inside(root.path, join(root.path, name));
				await root.storage.assertPrivateDirectory(stand, SLOT_ERROR);
				const quarantine = inside(root.path, root.storage.temporary(root.path, "spare-retired"));
				await root.storage.move(stand, quarantine);
				retired.push(quarantine);
			}
		});
		const removed = await Promise.allSettled(retired.map(path => root.storage.remove(path)));
		const failures = removed.flatMap(result => result.status === "rejected" ? [result.reason] : []);
		if (failures.length > 0) throw new AggregateError(failures, "Spare cleanup failed.");
	};

	const standGeneration = async (request: WarmRequest, signal: AbortSignal): Promise<"ready" | "skipped"> => {
		const { repository, origin, branch } = request;
		checkActive(signal);
		const owned = await ownedRoot();
		checkActive(signal);
		const root = boundedRoot(owned, signal, "workers.spare-warm");
		const name = spareStand(repository, branch);
		const standing = await names(root);
		checkActive(signal);
		if (standing.some(other => other !== name)) return "skipped";
		await withTemporary(root, "spare", async generation => {
			await cloneInto(root, generation, origin, branch);
			checkActive(signal);
			const previous = inside(root.path, root.storage.temporary(root.path, "spare-retired"));
			await exclusive(async () => {
				checkActive(signal);
				const stand = inside(root.path, join(root.path, name));
				const existing = await root.storage.standingAt(stand);
				checkActive(signal);
				if (existing !== undefined) {
					await root.storage.assertPrivateDirectory(stand, SLOT_ERROR);
					checkActive(signal);
					await root.storage.move(stand, previous);
				}
				try {
					checkActive(signal);
					await root.storage.move(generation, stand);
				} catch (error) {
					if (existing !== undefined) {
						try { await root.storage.move(previous, stand); }
						catch (rollback) { throw new AggregateError([error, rollback], "Spare publication and rollback failed; the previous generation is retained."); }
					}
					throw error;
				}
			});
			await root.storage.remove(previous);
		});
		return "ready";
	};

	const warm = (repository: ManagedRepository, origin: string, branch: string): void => {
		const request = { repository, origin, branch };
		if (warming !== undefined) { queued = request; return; }
		warming = managed({ kind: "warm", repository, branch }, signal => standGeneration(request, signal))
			.finally(() => {
				warming = undefined;
				const next = queued;
				queued = undefined;
				if (next !== undefined) warm(next.repository, next.origin, next.branch);
			});
	};

	const claim = (root: ManagedRoot, expected: SlotIdentity, destination: string, spareBranch: string): Promise<PreparedWorkspace | undefined> =>
		withTemporary(root, expected.slot, async temporary => {
			const stand = inside(root.path, join(root.path, spareStand(expected.repository, spareBranch)));
			const taken = await exclusive(async () => {
				try { await root.storage.move(stand, temporary); return true; }
				catch (error) { if (isMissing(error)) return false; throw error; }
			});
			if (!taken) return undefined;
			const checkout = inside(root.path, join(temporary, "checkout"));
			await root.storage.assertCheckout(root.path, checkout);
			if (spareBranch !== expected.branch) {
				await root.git(["fetch", "--no-tags", "--no-auto-maintenance", "origin", branchRefspec(expected.branch)], { cwd: checkout, timeoutMs: CLONE_TIMEOUT_MS });
				await root.git(["checkout", "-B", expected.branch, trackingRef(expected.branch)], { cwd: checkout });
			}
			return publishCheckout(root, temporary, destination, expected);
		});

	const fetch = (root: ManagedRoot, workspace: PreparedWorkspace): void => {
		void managed({ kind: "fetch", workspace }, async signal => {
			const owned = boundedRoot(root, signal, "workers.clone-fetch");
			await owned.git(["fetch", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance", "origin", branchRefspec(workspace.branch)], { cwd: workspace.checkout, timeoutMs: CLONE_TIMEOUT_MS });
			return "ready";
		});
	};
	return { claim, warm, fetch, trim };
};
