/* One slot's record on disk: `metadata.json` says what the checkout beside it
   answers for (its identity) and the head it was published at, and the
   checkout itself is proved private, inside the root, and a real git tree. */
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

import { isRecord } from "./decode";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository } from "./managed-repositories";
import { assertPrivateDirectory, inside as insideRoot, isMissing, readPrivateJson } from "./private-state";

export const SLOT_ERROR = "The managed workspace is not owned state.";
export const HEAD = /^[0-9a-f]{40}$/;

/** What a slot is for: the checkout it holds answers for exactly this. */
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

/** What stands at the path — or nothing; any other refusal is the caller's. */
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

/** The metadata of a slot that must answer for exactly `expected`. */
export const readMetadata = async (path: string, expected: SlotIdentity): Promise<Metadata> =>
	exactMetadata(await readMetadataValue(path), expected);

/** The metadata of a slot whose repository and branch the file itself names —
 *  still proved against the catalogue's origin and the slot it sits in. */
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

/** A checkout this root owns: private, inside the root, with a real `.git`. */
export const assertCheckout = async (root: string, checkout: string): Promise<void> => {
	const canonical = await assertPrivateDirectory(checkout, SLOT_ERROR);
	inside(root, canonical);
	const git = await lstat(join(checkout, ".git"));
	if (git.isSymbolicLink() || !git.isDirectory()) throw new Error(SLOT_ERROR);
};
