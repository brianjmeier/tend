import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

import { UNVERIFIED, type CloneRetention } from "./clone-retention";
import { isRecord } from "./decode";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { assertPrivateDirectory, inside as insideRoot, isMissing, ownedByCurrentUser, privateReadableFile, readPrivateJson } from "./private-state";

export const SLOT_ERROR = "The managed workspace is not owned state.";
export const HEAD = /^[0-9a-f]{40}$/;

export type SlotIdentity = {
	version: 1;
	slot: string;
	repository: ManagedRepository;
	origin: string;
	branch: string;
};

export type Metadata = SlotIdentity & { head: string };

export const inside = (root: string, candidate: string): string =>
	insideRoot(root, candidate, SLOT_ERROR);

export const standingAt = async (path: string) => {
	try {
		return await lstat(path);
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
};

const exactMetadata = (value: unknown, expected: SlotIdentity): Metadata => {
	if (
		!isRecord(value) ||
		Object.keys(value).sort().join(",") !==
			"branch,head,origin,repository,slot,version" ||
		value.version !== 1 ||
		value.slot !== expected.slot ||
		value.repository !== expected.repository ||
		value.origin !== expected.origin ||
		value.branch !== expected.branch ||
		typeof value.head !== "string" ||
		!HEAD.test(value.head)
	) {
		throw new Error(SLOT_ERROR);
	}
	return value as Metadata;
};

const readMetadataValue = async (path: string): Promise<unknown> => {
	const parsed = await readPrivateJson(path, {
		maxBytes: 4_096,
		stateError: SLOT_ERROR,
		shapeError: SLOT_ERROR,
	});
	if (parsed === undefined) throw new Error(SLOT_ERROR);
	return parsed;
};

export const readMetadata = async (path: string, expected: SlotIdentity): Promise<Metadata> =>
	exactMetadata(await readMetadataValue(path), expected);

export const readOwnedMetadata = async (
	path: string,
	slot: string,
	repositories: ManagedRepositories,
): Promise<Metadata> => {
	const value = await readMetadataValue(path);
	if (!isRecord(value) || !isManagedRepository(value.repository, repositories) || typeof value.branch !== "string") {
		throw new Error(SLOT_ERROR);
	}
	return exactMetadata(value, {
		version: 1,
		slot,
		repository: value.repository,
		origin: repositories[value.repository].origin,
		branch: value.branch,
	});
};

export const writeMetadata = async (path: string, metadata: Metadata): Promise<void> => {
	const handle = await open(
		path,
		constants.O_WRONLY |
			constants.O_CREAT |
			constants.O_EXCL |
			constants.O_NOFOLLOW,
		0o600,
	);
	try {
		await handle.writeFile(`${JSON.stringify(metadata)}\n`);
		await handle.sync();
	} finally {
		await handle.close();
	}
};

export const assertCheckout = async (root: string, checkout: string): Promise<void> => {
	const canonical = await assertPrivateDirectory(checkout, SLOT_ERROR);
	inside(root, canonical);
	const git = await lstat(join(checkout, ".git"));
	if (git.isSymbolicLink() || !git.isDirectory()) throw new Error(SLOT_ERROR);
};

export type CloneOwnership = { readonly owned: Metadata } | { readonly kept: CloneRetention };

const recordedMetadata = async (path: string, slot: string, repositories: ManagedRepositories): Promise<Metadata | CloneRetention> => {
	const info = await standingAt(path);
	if (info === undefined) return UNVERIFIED.metadataMissing;
	if (!info.isSymbolicLink() && info.isFile() && ownedByCurrentUser(info.uid) && (info.mode & 0o077) !== 0) return UNVERIFIED.metadataPermissions(path);
	if (!privateReadableFile(info, 4_096)) return UNVERIFIED.metadataMismatched;
	const value = await readMetadataValue(path).catch(() => undefined);
	if (!isRecord(value) || typeof value.repository !== "string" || typeof value.origin !== "string" || typeof value.branch !== "string") {
		return UNVERIFIED.metadataMismatched;
	}
	if (!isManagedRepository(value.repository, repositories)) return UNVERIFIED.repositoryUnmanaged(value.repository);
	try {
		return exactMetadata(value, { version: 1, slot, repository: value.repository, origin: value.origin, branch: value.branch });
	} catch {
		return UNVERIFIED.metadataMismatched;
	}
};

const checkoutProblem = async (checkout: string): Promise<CloneRetention | undefined> => {
	const info = await standingAt(checkout);
	if (info === undefined || info.isSymbolicLink() || !info.isDirectory()) return UNVERIFIED.checkoutMissing;
	if (!ownedByCurrentUser(info.uid)) return UNVERIFIED.checkoutOwner(checkout);
	if ((info.mode & 0o077) !== 0) return UNVERIFIED.checkoutPermissions(checkout);
	const git = await standingAt(join(checkout, ".git"));
	if (git === undefined || git.isSymbolicLink() || !git.isDirectory()) return UNVERIFIED.gitNotDirectory(join(checkout, ".git"));
	return undefined;
};

export const verifyOwnedClone = async (
	root: string,
	destination: string,
	slot: string,
	repositories: ManagedRepositories,
): Promise<CloneOwnership> => {
	const recorded = await recordedMetadata(join(destination, "metadata.json"), slot, repositories);
	if (!("head" in recorded)) return { kept: recorded };
	const checkout = join(destination, "checkout");
	const problem = await checkoutProblem(checkout);
	if (problem !== undefined) return { kept: problem };
	await assertCheckout(root, checkout);
	return { owned: recorded };
};
