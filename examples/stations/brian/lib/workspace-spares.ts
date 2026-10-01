/*
 * One spare clone per root.
 *
 * The expensive part of a fresh workspace is the clone, so each root keeps one
 * standing spare total, made in the background after a prepare revealed the
 * demand. The next prepare claims it by an atomic rename — which is also the
 * whole race protocol: whoever renames first owns it, and a loser simply pays
 * for the ordinary clone it would have paid for anyway. A spare is never
 * handed over stale: one a warm brought to its branch's head within
 * `SPARE_FRESH_MS` is claimed as it stands, any other is brought forward with
 * a fetch of the delta as it is claimed. Spare directories wear dot-names, so
 * `list()` and reclamation never see them.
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

/** A spare brought to its branch's head this recently is claimed as it stands. */
export const SPARE_FRESH_MS = 2 * 60 * 1000;
/** A standing spare older than this is brought forward again by the next warm. */
export const SPARE_REFRESH_MS = 60 * 1000;

/** When each standing spare last reached its branch's head, by root and
 *  stand, in this process. A claim takes the spare, and its moment with it. */
const reachedHead = new Map<string, number>();
const headKey = (root: ManagedRoot, stand: string): string => `${root.configured}\0${stand}`;

/** Fetch the branch's head and move the tree only when the head moved. */
const fetchHead = async (root: ManagedRoot, checkout: string, branch: string): Promise<void> => {
	/* The refspec names the remote-tracking ref on purpose: a bare branch
	   name only writes FETCH_HEAD in a single-branch clone, and a checkout
	   whose head no origin ref reaches is retained forever as local work. */
	await root.git(["fetch", "--depth", "1", "origin", `+refs/heads/${branch}:${trackingRef(branch)}`], {
		cwd: checkout,
		timeoutMs: CLONE_TIMEOUT_MS,
	});
	const [head, fetched] = await Promise.all([
		root.git(["rev-parse", "HEAD"], { cwd: checkout }),
		root.git(["rev-parse", trackingRef(branch)], { cwd: checkout }),
	]);
	if (head.trim() !== fetched.trim()) await root.git(["reset", "--hard", trackingRef(branch)], { cwd: checkout });
};

/** The background spare clones in flight, at most one per root.
 *  Module state on purpose: instances are created per call, the work is per
 *  disk, and two instances must not clone the same spare twice. Keyed by the
 *  configured root, not the canonical one, so a second instance sees the
 *  same warm without touching the filesystem. */
const warming = new Map<string, Promise<void>>();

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
 *  root — or, when this repository and branch's spare already stands and
 *  reached its head more than `SPARE_REFRESH_MS` ago, bring it forward, so
 *  a claim takes it without a fetch. Repository and branch choose its
 *  contents, never the number of spares. A warm that fails costs nothing:
 *  the next prepare simply pays for its own fetch or clone. */
export const warmSpare = (
	root: ManagedRoot,
	repository: ManagedRepository,
	origin: string,
	branch: string,
	now: () => number = Date.now,
): void => {
	const name = spareStand(repository, branch);
	const key = headKey(root, name);
	if (warming.has(root.configured) || now() - (reachedHead.get(key) ?? 0) < SPARE_REFRESH_MS) return;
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
		reachedHead.set(key, now());
	})();
	warming.set(
		root.configured,
		operation
			.catch(() => undefined)
			.finally(() => {
				warming.delete(root.configured);
			}),
	);
};

/** Take the standing spare, if one stands. The rename is the whole claim:
 *  it either moves the complete spare into this prepare's private name or
 *  throws ENOENT, so two racing prepares can never share one. A claimed
 *  spare not fresh from a warm is brought forward to today's head — a fetch
 *  of the delta, not the clone it replaces — and anything wrong discards it
 *  and answers `undefined`: the fallback is the ordinary clone, so a spare
 *  can only ever save time. */
export const claimSpare = (
	root: ManagedRoot,
	expected: SlotIdentity,
	destination: string,
	spareBranch: string,
): Promise<PreparedWorkspace | undefined> =>
	withTemporary(root, expected.slot, async (temporary) => {
		const name = spareStand(expected.repository, spareBranch);
		const stand = inside(root.path, join(root.path, name));
		const reached = reachedHead.get(headKey(root, name)) ?? 0;
		reachedHead.delete(headKey(root, name));
		try {
			await rename(stand, temporary);
		} catch {
			/* No spare stands, or someone else took it first. */
			return undefined;
		}
		const checkout = inside(root.path, join(temporary, "checkout"));
		await assertCheckout(root.path, checkout);
		/* No branch check: the stand's own name encodes the branch it was
		   cloned from. A spare of this very branch that a warm brought to its
		   head within SPARE_FRESH_MS — no warm touching it now — is today's
		   head already; any other is fetched at exactly `expected.branch`,
		   which is also why a spare of the default branch may seed another. */
		const isFresh =
			spareBranch === expected.branch &&
			!warming.has(root.configured) &&
			Date.now() - reached < SPARE_FRESH_MS;
		if (!isFresh) await fetchHead(root, checkout, expected.branch);
		if (spareBranch !== expected.branch) {
			/* The tree already sits at the fetched head; this only makes the
			   checkout wear the expected branch's own name, so a session
			   reading `git status` is never told it is on the spare's. */
			await root.git(["checkout", "-B", expected.branch], { cwd: checkout });
		}
		return publishCheckout(root, temporary, destination, expected);
		/* Whatever went wrong — a bad checkout, an unreachable origin, a
		   failed fetch — the spare is already swept and the ordinary clone
		   below answers instead, with its own honest error if the world is
		   truly broken. Nothing is reported here on purpose. */
	}).catch(() => undefined);
