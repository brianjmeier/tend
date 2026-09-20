/* How a checkout gets into a slot: cloned into a private temporary of the
   root, proved, stamped with the slot's metadata and moved into place whole —
   or, when a slot already stands, read back from what it holds. */
import { randomUUID } from "node:crypto";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import type { ManagedCommandOptions } from "./managed-command";
import type { ManagedRepository } from "./managed-repositories";
import { assertPrivateDirectory, hasCode } from "./private-state";
import { assertCheckout, HEAD, inside, readMetadata, SLOT_ERROR, writeMetadata, type SlotIdentity } from "./workspace-metadata";

export type PreparedWorkspace = {
	slot: string;
	repository: ManagedRepository;
	branch: string;
	checkout: string;
	head: string;
	created: boolean;
};

/** A managed root as one verb sees it: the private directory it was proved
 *  to be, the configured path it was asked for, and git run in it. */
export type ManagedRoot = {
	readonly path: string;
	readonly configured: string;
	git(argv: readonly string[], options: ManagedCommandOptions): Promise<string>;
};

export const CLONE_TIMEOUT_MS = 20 * 60 * 1_000;

/** A rename refused because a directory already stands at the destination. */
const isOccupied = (error: unknown): boolean =>
	hasCode(error, "ENOTEMPTY") || hasCode(error, "EEXIST");

/** A private temporary in the root, torn down unless the work published it
 *  by renaming it away — `rm` with force is a no-op on a name that was
 *  moved. Every clone, claim, and spare goes through here. */
export const withTemporary = async <T>(
	root: ManagedRoot,
	prefix: string,
	work: (temporary: string) => Promise<T>,
): Promise<T> => {
	const temporary = inside(root.path, join(root.path, `.${prefix}-${randomUUID()}.tmp`));
	try {
		return await work(temporary);
	} finally {
		await rm(temporary, { recursive: true, force: true });
	}
};

/** Clone into the temporary and leave a verified private checkout. */
export const cloneInto = async (
	root: ManagedRoot,
	temporary: string,
	origin: string,
	branch: string,
): Promise<void> => {
	await mkdir(temporary, { mode: 0o700 });
	await root.git(
		["clone", "--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", branch, origin, "checkout"],
		{ cwd: temporary, timeoutMs: CLONE_TIMEOUT_MS },
	);
	const checkout = inside(root.path, join(temporary, "checkout"));
	await chmod(checkout, 0o700);
	await assertCheckout(root.path, checkout);
};

/** The slot that already stands, read back and proved. */
export const loadExisting = async (
	root: ManagedRoot,
	destination: string,
	expected: SlotIdentity,
): Promise<PreparedWorkspace> => {
	await assertPrivateDirectory(destination, SLOT_ERROR);
	const metadata = await readMetadata(join(destination, "metadata.json"), expected);
	const checkout = inside(root.path, join(destination, "checkout"));
	await assertCheckout(root.path, checkout);
	return {
		slot: metadata.slot,
		repository: metadata.repository,
		branch: metadata.branch,
		checkout,
		head: metadata.head,
		created: false,
	};
};

/** The one publish path: prove the checkout answers for the expected
 *  origin, stamp the slot's metadata, and move it into place whole. */
export const publishCheckout = async (
	root: ManagedRoot,
	temporary: string,
	destination: string,
	expected: SlotIdentity,
): Promise<PreparedWorkspace> => {
	const checkout = inside(root.path, join(temporary, "checkout"));
	const remote = await root.git(["remote", "get-url", "origin"], { cwd: checkout });
	if (remote.trim() !== expected.origin) {
		throw new Error("The managed checkout has the wrong origin.");
	}
	const revision = await root.git(["rev-parse", "HEAD"], { cwd: checkout });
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
		if (!isOccupied(error)) throw error;
		return loadExisting(root, destination, expected);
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
