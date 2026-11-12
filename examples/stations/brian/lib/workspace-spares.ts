import { createHash } from "node:crypto";
import { join } from "node:path";
import { trackingRef } from "./git-branch";
import { isStoppedPass } from "./errors";
import type { ManagedCommandHost } from "./managed-command";
import type { ManagedRepository } from "./managed-repositories";
import { hasCode, isMissing } from "./private-state";
import { CLONE_TIMEOUT_MS, cloneInto, publishCheckout, withTemporary, type ManagedRoot, type PreparedWorkspace } from "./workspace-checkout";
import { HEAD, inside, SLOT_ERROR, type SlotIdentity } from "./workspace-metadata";

const spareStand = (repository: ManagedRepository, branch: string): string =>
	`.spare-${repository}-${createHash("sha256").update(branch).digest("hex").slice(0, 16)}`;
const SPARE_STAND = /^\.spare-[a-z0-9-]+-[a-f0-9]{16}$/;
const branchRefspec = (branch: string): string => `+refs/heads/${branch}:${trackingRef(branch)}`;

export type WorkspaceBackgroundWork =
	| { kind: "warm"; repository: ManagedRepository; branch: string }
	| { kind: "claim"; repository: ManagedRepository; branch: string; slot: string }
	| { kind: "fetch"; workspace: PreparedWorkspace };
export type WorkspaceBackgroundOutcome = { work: WorkspaceBackgroundWork } & (
	| { status: "ready" | "skipped" }
	| { status: "failed" | "cancelled"; error: unknown }
);

class UnusableSpareError extends Error {}

type WarmRequest = { repository: ManagedRepository; origin: string; branch: string };
export type SpareCaller = { host: ManagedCommandHost; ownedRoot(): Promise<ManagedRoot> };
export const createWorkspaceSpares = ({ report }: {
	report(outcome: WorkspaceBackgroundOutcome): void;
}) => {
	let publishing = Promise.resolve();
	let publicationFailure: AggregateError | undefined;
	let warming: Promise<void> | undefined;
	let queued: { caller: SpareCaller; request: WarmRequest } | undefined;
	let stranded: WarmRequest | undefined;
	const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
		const result = publishing.then(() => {
			if (publicationFailure !== undefined) throw publicationFailure;
			return work();
		});
		publishing = result.then(() => undefined, () => undefined);
		return result;
	};
	const checkActive = (signal: AbortSignal): void => {
		if (signal.aborted) throw new Error("Workspace background work was cancelled.");
	};
	const managed = (host: ManagedCommandHost, work: WorkspaceBackgroundWork, perform: (signal: AbortSignal) => Promise<"ready" | "skipped">): Promise<WorkspaceBackgroundOutcome> => {
		const controller = new AbortController();
		let cancelled = false;
		const operation = Promise.resolve().then(() => host.manage(() => {
			let settled = false;
			const result = Promise.resolve().then(() => perform(controller.signal)).finally(() => { settled = true; });
			return {
				result,
				teardown: async () => {
					if (!settled) { cancelled = true; controller.abort(); }
					await Promise.allSettled([result]);
				},
			};
		}));
		return operation.then(
			(status) => {
				const outcome: WorkspaceBackgroundOutcome = { work, status };
				report(outcome);
				return outcome;
			},
			(error: unknown) => {
				const outcome: WorkspaceBackgroundOutcome = { work, status: cancelled ? "cancelled" : "failed", error };
				report(outcome);
				return outcome;
			},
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

	const sweep = (root: ManagedRoot, olderThanMs: number): Promise<void> => exclusive(async () => {
		for (const path of await root.storage.abandoned(root.path, olderThanMs)) await root.storage.remove(inside(root.path, path));
	});

	const standGeneration = async (ownedRoot: SpareCaller["ownedRoot"], request: WarmRequest, signal: AbortSignal): Promise<"ready" | "skipped"> => {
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
			await root.storage.assertPrivateDirectory(generation, SLOT_ERROR);
			const candidate = await root.storage.standingAt(generation);
			if (candidate === undefined) throw new Error(SLOT_ERROR);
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
					checkActive(signal);
				} catch (error) {
					let detached: string | undefined;
					try {
						const published = await root.storage.standingAt(stand);
						if (published !== undefined) {
							if (published.dev !== candidate.dev || published.ino !== candidate.ino) throw new Error(SLOT_ERROR);
							await root.storage.assertPrivateDirectory(stand, SLOT_ERROR);
							detached = inside(root.path, root.storage.temporary(root.path, "spare-retired"));
							await root.storage.move(stand, detached);
						}
						if (existing !== undefined) await root.storage.move(previous, stand);
					} catch (rollback) {
						publicationFailure = new AggregateError([error, rollback], "Spare publication and rollback failed; recoverable generations are retained.");
						throw publicationFailure;
					}
					if (detached !== undefined) {
						try { await root.storage.remove(detached); }
						catch (cleanup) { throw new AggregateError([error, cleanup], "Spare publication and cleanup failed."); }
					}
					throw error;
				}
			});
			await root.storage.remove(previous);
		});
		return "ready";
	};

	const warm = (caller: SpareCaller, request: WarmRequest): void => {
		stranded = undefined;
		if (warming !== undefined) { queued = { caller, request }; return; }
		warming = managed(caller.host, { kind: "warm", repository: request.repository, branch: request.branch }, signal => standGeneration(caller.ownedRoot, request, signal))
			.then((outcome) => {
				if ("error" in outcome && isStoppedPass(outcome.error)) stranded = request;
			})
			.finally(() => {
				warming = undefined;
				const next = queued;
				queued = undefined;
				if (next !== undefined) warm(next.caller, next.request);
			});
	};

	const rearm = (caller: SpareCaller): void => {
		if (stranded === undefined || warming !== undefined) return;
		warm(caller, stranded);
	};

	const claim = async (root: ManagedRoot, expected: SlotIdentity, destination: string, spareBranch: string): Promise<PreparedWorkspace | undefined> => {
		try {
			return await withTemporary(root, expected.slot, async temporary => {
				const stand = inside(root.path, join(root.path, spareStand(expected.repository, spareBranch)));
				const taken = await exclusive(async () => {
					try { await root.storage.move(stand, temporary); return true; }
					catch (error) { if (isMissing(error)) return false; throw error; }
				});
				if (!taken) return undefined;
				await root.storage.assertPrivateDirectory(temporary, SLOT_ERROR);
				const checkout = inside(root.path, join(temporary, "checkout"));
				if (await root.storage.standingAt(checkout) === undefined) throw new UnusableSpareError("The spare has no checkout.");
				await root.storage.assertPrivateDirectory(checkout, SLOT_ERROR);
				if (await root.storage.standingAt(join(checkout, ".git")) === undefined) throw new UnusableSpareError("The spare checkout has no Git state.");
				await root.storage.assertCheckout(root.path, checkout);
				const probe = async (argv: readonly string[]): Promise<string> => {
					try { return await root.git(argv, { cwd: checkout, env: { LC_ALL: "C" } }); }
					catch (error) {
						if (hasCode(error, "WORKSPACE_GIT_CONTENT")) throw new UnusableSpareError(String(error), { cause: error });
						throw error;
					}
				};
				const origin = await probe(["remote", "get-url", "origin"]);
				if (origin.trim() !== expected.origin) throw new UnusableSpareError("The managed checkout has the wrong origin.");
				const revision = await probe(["rev-parse", "HEAD"]);
				if (!HEAD.test(revision.trim().toLowerCase())) throw new UnusableSpareError("Git returned an invalid managed revision.");
				if (spareBranch !== expected.branch) {
					await root.git(["fetch", "--no-tags", "--no-auto-maintenance", "origin", branchRefspec(expected.branch)], { cwd: checkout, timeoutMs: CLONE_TIMEOUT_MS });
					await root.git(["checkout", "-B", expected.branch, trackingRef(expected.branch)], { cwd: checkout });
				}
				return publishCheckout(root, temporary, destination, expected);
			});
		} catch (error) {
			if (!(error instanceof UnusableSpareError)) throw error;
			report({ work: { kind: "claim", repository: expected.repository, branch: expected.branch, slot: expected.slot }, status: "skipped" });
			return undefined;
		}
	};

	const fetch = (host: ManagedCommandHost, root: ManagedRoot, workspace: PreparedWorkspace): void => {
		void managed(host, { kind: "fetch", workspace }, async signal => {
			const owned = boundedRoot(root, signal, "workers.clone-fetch");
			await owned.git(["fetch", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance", "origin", branchRefspec(workspace.branch)], { cwd: workspace.checkout, timeoutMs: CLONE_TIMEOUT_MS });
			return "ready";
		});
	};
	return { claim, warm, rearm, fetch, trim, sweep };
};
