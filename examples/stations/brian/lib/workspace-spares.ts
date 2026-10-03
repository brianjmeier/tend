import { createHash } from "node:crypto";
import { readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import type { ManagedRepository } from "./managed-repositories";
import { assertPrivateDirectory } from "./private-state";
import { CLONE_TIMEOUT_MS, cloneInto, publishCheckout, withTemporary, type ManagedRoot, type PreparedWorkspace } from "./workspace-checkout";
import { assertCheckout, inside, SLOT_ERROR, type SlotIdentity } from "./workspace-metadata";

const spareStand = (repository: ManagedRepository, branch: string): string =>
	`.spare-${repository}-${createHash("sha256").update(branch).digest("hex").slice(0, 16)}`;

const SPARE_STAND = /^\.spare-[a-z0-9-]+-[a-f0-9]{16}$/;

const trackingRef = (branch: string): string => `refs/remotes/origin/${branch}`;

const branchRefspec = (branch: string): string => `+refs/heads/${branch}:${trackingRef(branch)}`;

const fetchHead = async (root: ManagedRoot, checkout: string, branch: string): Promise<void> => {
	await root.git(["fetch", "--depth", "1", "origin", branchRefspec(branch)], {
		cwd: checkout,
		timeoutMs: CLONE_TIMEOUT_MS,
	});
	const [head, fetched] = await Promise.all([
		root.git(["rev-parse", "HEAD"], { cwd: checkout }),
		root.git(["rev-parse", trackingRef(branch)], { cwd: checkout }),
	]);
	if (head.trim() !== fetched.trim()) await root.git(["reset", "--hard", trackingRef(branch)], { cwd: checkout });
};

const catchUp = async (root: ManagedRoot, checkout: string, branch: string, claimedHead: string): Promise<void> => {
	await root.git(["fetch", "--no-tags", "origin", branchRefspec(branch)], { cwd: checkout, timeoutMs: CLONE_TIMEOUT_MS });
	const [onBranch, head, changes] = await Promise.all([
		root.git(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: checkout }),
		root.git(["rev-parse", "HEAD"], { cwd: checkout }),
		root.git(["status", "--porcelain=v1", "--untracked-files=all"], { cwd: checkout }),
	]);
	const isUntouched = onBranch.trim() === branch && head.trim().toLowerCase() === claimedHead && changes.trim() === "";
	if (isUntouched) await root.git(["merge", "--ff-only", "--quiet", trackingRef(branch)], { cwd: checkout });
};

const warming = new Map<string, Promise<void>>();
const queued = new Map<string, Promise<void>>();

export const trimSpares = async (root: ManagedRoot, keep: number): Promise<string[]> => {
	const entries = (await readdir(root.path)).filter((name) => SPARE_STAND.test(name)).sort();
	for (const name of entries.slice(keep)) {
		const path = inside(root.path, join(root.path, name));
		await assertPrivateDirectory(path, SLOT_ERROR);
		await rm(path, { recursive: true, force: true });
	}
	return entries.slice(0, keep);
};

export const warmSpare = (
	root: ManagedRoot,
	repository: ManagedRepository,
	origin: string,
	branch: string,
): Promise<void> => {
	const inFlight = warming.get(root.configured);
	if (inFlight !== undefined) {
		const waiting = queued.get(root.configured);
		if (waiting !== undefined) return waiting;
		const next = inFlight.then(() => {
			queued.delete(root.configured);
			return warmSpare(root, repository, origin, branch);
		});
		queued.set(root.configured, next);
		return next;
	}
	const name = spareStand(repository, branch);
	const stand = inside(root.path, join(root.path, name));
	const operation = (async () => {
		const standing = await trimSpares(root, 1);
		if (standing.length > 0 && standing[0] !== name) return;
		if (standing.length > 0) await fetchHead(root, join(stand, "checkout"), branch);
		else {
			await withTemporary(root, "spare", async (temporary) => {
				await cloneInto(root, temporary, origin, branch);
				await rename(temporary, stand);
			});
		}
	})();
	const settled = operation
		.catch(() => undefined)
		.finally(() => {
			warming.delete(root.configured);
		});
	warming.set(root.configured, settled);
	return settled;
};

export type ClaimedSpare = {
	prepared: PreparedWorkspace;
	caughtUp: Promise<void>;
};

export const claimSpare = async (
	root: ManagedRoot,
	expected: SlotIdentity,
	destination: string,
	spareBranch: string,
): Promise<ClaimedSpare | undefined> => {
	const prepared = await withTemporary(root, expected.slot, async (temporary) => {
		const stand = inside(root.path, join(root.path, spareStand(expected.repository, spareBranch)));
		try {
			await rename(stand, temporary);
		} catch {
			return undefined;
		}
		const checkout = inside(root.path, join(temporary, "checkout"));
		await assertCheckout(root.path, checkout);
		if (spareBranch !== expected.branch) {
			await fetchHead(root, checkout, expected.branch);
			await root.git(["checkout", "-B", expected.branch], { cwd: checkout });
		}
		return publishCheckout(root, temporary, destination, expected);
	}).catch(() => undefined);
	if (prepared === undefined) return undefined;
	const caughtUp =
		spareBranch === expected.branch
			? (warming.get(root.configured) ?? Promise.resolve())
					.then(() => catchUp(root, prepared.checkout, expected.branch, prepared.head))
					.catch(() => undefined)
			: Promise.resolve();
	return { prepared, caughtUp };
};
