import { join } from "node:path";

import type { ManagedCommandOptions } from "./managed-command";
import type { ManagedRepository } from "./managed-repositories";
import { hasCode } from "./private-state";
import { HEAD, inside, SLOT_ERROR, type SlotIdentity } from "./workspace-metadata";
import type { WorkspaceStorage } from "./workspace-storage";

export type PreparedWorkspace = {
	slot: string;
	repository: ManagedRepository;
	branch: string;
	checkout: string;
	head: string;
	created: boolean;
};

export type ManagedRoot = {
	readonly path: string;
	readonly storage: WorkspaceStorage;
	git(argv: readonly string[], options: ManagedCommandOptions): Promise<string>;
};

export const CLONE_TIMEOUT_MS = 20 * 60 * 1_000;

const isOccupied = (error: unknown): boolean =>
	hasCode(error, "ENOTEMPTY") || hasCode(error, "EEXIST");

export const withTemporary = async <T>(
	root: ManagedRoot,
	prefix: string,
	work: (temporary: string) => Promise<T>,
): Promise<T> => {
	const temporary = inside(root.path, root.storage.temporary(root.path, prefix));
	const [result] = await Promise.allSettled([work(temporary)]);
	try {
		await root.storage.remove(temporary);
	} catch (error) {
		if (result.status === "rejected") throw new AggregateError([result.reason, error], "Workspace operation and cleanup failed.");
		throw error;
	}
	if (result.status === "rejected") throw result.reason;
	return result.value;
};

export const cloneInto = async (
	root: ManagedRoot,
	temporary: string,
	origin: string,
	branch: string,
): Promise<void> => {
	await root.storage.createDirectory(temporary);
	await root.git(
		["clone", "--depth", "1", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", branch, origin, "checkout"],
		{ cwd: temporary, timeoutMs: CLONE_TIMEOUT_MS },
	);
	const checkout = inside(root.path, join(temporary, "checkout"));
	await root.storage.makePrivate(checkout);
	await root.storage.assertCheckout(root.path, checkout);
};

export const loadExisting = async (
	root: ManagedRoot,
	destination: string,
	expected: SlotIdentity,
): Promise<PreparedWorkspace> => {
	await root.storage.assertPrivateDirectory(destination, SLOT_ERROR);
	const metadata = await root.storage.readMetadata(join(destination, "metadata.json"), expected);
	const checkout = inside(root.path, join(destination, "checkout"));
	await root.storage.assertCheckout(root.path, checkout);
	return {
		slot: metadata.slot,
		repository: metadata.repository,
		branch: metadata.branch,
		checkout,
		head: metadata.head,
		created: false,
	};
};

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
	await root.storage.writeMetadata(join(temporary, "metadata.json"), { ...expected, head });
	try {
		await root.storage.move(temporary, destination);
	} catch (error) {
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
