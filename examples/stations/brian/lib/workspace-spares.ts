/*
 * One spare clone per root.
 *
 * The expensive part of a fresh workspace is the clone, so each root keeps one
 * standing spare total, made in the background after a prepare revealed the
 * demand. The next prepare claims it by an atomic rename — which is also the
 * whole race protocol: whoever renames first owns it, and a loser simply pays
 * for the ordinary clone it would have paid for anyway. A claim for the
 * spare's own branch never waits on the network: the spare is taken as it
 * stands, and the claimed checkout catches up with its branch's head in the
 * background, moving only while it is still untouched. Spare directories wear
 * dot-names, so `list()` and reclamation never see them.
 */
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

/* The refspec names the remote-tracking ref on purpose: a bare branch name
   only writes FETCH_HEAD in a single-branch clone, and a checkout whose head
   no origin ref reaches is retained forever as local work. */
const branchRefspec = (branch: string): string => `+refs/heads/${branch}:${trackingRef(branch)}`;

/** Fetch the branch's head and move the tree only when the head moved. */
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

/** Bring a claimed checkout to its branch's head, but only while it is still
 *  exactly as claimed: on the branch, at the claimed head, nothing changed.
 *  The fetch has no depth, so the new commits join the history the checkout
 *  already holds: the fast-forward then refuses anything a Worker did in
 *  between, and a Worker that did something finds the fetched ref waiting
 *  for a quick `git pull`. */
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

/** The background spare clones in flight, at most one per root, and the one
 *  warm asked for while it ran. Module state on purpose: instances are
 *  created per call, the work is per disk, and two instances must not clone
 *  the same spare twice. Keyed by the configured root, not the canonical one,
 *  so a second instance sees the same warm without touching the filesystem. */
const warming = new Map<string, Promise<void>>();
const queued = new Map<string, Promise<void>>();

/** Keep the first `keep` spares standing, remove the rest; the kept names. */
export const trimSpares = async (root: ManagedRoot, keep: number): Promise<string[]> => {
	const entries = (await readdir(root.path)).filter((name) => SPARE_STAND.test(name)).sort();
	for (const name of entries.slice(keep)) {
		const path = inside(root.path, join(root.path, name));
		await assertPrivateDirectory(path, SLOT_ERROR);
		await rm(path, { recursive: true, force: true });
	}
	return entries.slice(0, keep);
};

/** Clone the next spare in the background, at most one for the entire
 *  root — or, when this repository and branch's spare already stands, bring
 *  it forward. A warm asked for while another runs waits for it and then
 *  runs once, so a claim that took the spare mid-warm still sees it stand
 *  back up. Repository and branch choose its contents, never the number of
 *  spares. Answers when this warm has settled; it never rejects, because a
 *  warm that fails costs nothing — the next prepare simply clones. */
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
		// Sharing one budget across repositories/branches also reclaims old per-branch spares.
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

/** A claimed spare: the published workspace, and the background catch-up
 *  that settles — never rejecting — once the checkout reached its branch's
 *  head or was left alone. */
export type ClaimedSpare = {
	prepared: PreparedWorkspace;
	caughtUp: Promise<void>;
};

/** Take the standing spare, if one stands. The rename is the whole claim:
 *  it either moves the complete spare into this prepare's private name or
 *  throws ENOENT, so two racing prepares can never share one. A spare of
 *  this very branch is published as it stands — even while a warm is
 *  fetching into it — and catches up afterwards; a spare of another branch
 *  is fetched at exactly `expected.branch` first, since it is not that
 *  branch at all. Anything wrong discards it and answers `undefined`: the
 *  fallback is the ordinary clone, so a spare can only ever save time. */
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
			/* No spare stands, or someone else took it first. */
			return undefined;
		}
		const checkout = inside(root.path, join(temporary, "checkout"));
		await assertCheckout(root.path, checkout);
		if (spareBranch !== expected.branch) {
			await fetchHead(root, checkout, expected.branch);
			/* The tree already sits at the fetched head; this only makes the
			   checkout wear the expected branch's own name, so a session
			   reading `git status` is never told it is on the spare's. */
			await root.git(["checkout", "-B", expected.branch], { cwd: checkout });
		}
		return publishCheckout(root, temporary, destination, expected);
		/* Whatever went wrong — a bad checkout, an unreachable origin, a
		   failed fetch — the spare is already swept and the ordinary clone
		   answers instead, with its own honest error if the world is truly
		   broken. Nothing is reported here on purpose. */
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
