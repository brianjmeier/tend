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

export type ManagedRoot = {
	readonly path: string;
	readonly configured: string;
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
	const temporary = inside(root.path, join(root.path, `.${prefix}-${randomUUID()}.tmp`));
	try {
		return await work(temporary);
	} finally {
		await rm(temporary, { recursive: true, force: true });
	}
};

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
