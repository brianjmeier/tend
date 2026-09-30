// station-draft.ts — a Worker's draft of a station on disk: where it lives,
// how the owner's files are laid down as one, how it is read back as the
// source filesystem will read it, and the digest the daemon will compute for
// it (station-transfer.ts), so a replacement names the bytes the person saw.
import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { StationLoadManifest } from "tend";

import { inside, sessionDirectoryName, stateRoot } from "../lib/private-state";

export type StationDraftFile = { readonly path: string; readonly contents: string };

/** A tree as a remote source declares it: the manifest, the digest, the files base64-encoded. */
export type StationDraft = { manifest: StationLoadManifest; sourceDigest: string; files: StationDraftFile[] };

const NAME = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const MAXIMUM_FILES = 4096;
const MAXIMUM_BYTES = 64 * 1024 * 1024;

/** A name the source filesystem accepts: no dot-name, no `.bak`, no `node_modules`. */
const isPublishableName = (name: string): boolean =>
	NAME.test(name) && !name.toLowerCase().endsWith(".bak") && name.toLowerCase() !== "node_modules";

/** Where a Worker's draft of a station lives: outside its checkout, so the
 *  draft never shows up in its git status, and under a path the source
 *  filesystem accepts (no dot-names on the way down). */
export const draftsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string =>
	stateRoot(environment, "station-drafts");
const draftsOfSession = (sessionId: string, environment?: Readonly<Record<string, string | undefined>>, root = draftsRoot(environment)): string =>
	join(root, sessionDirectoryName(sessionId));
export const draftDirectory = (sessionId: string, stationId: string, environment?: Readonly<Record<string, string | undefined>>): string =>
	join(draftsOfSession(sessionId, environment), stationId);

/** The directory, proved to be one of this Worker's own drafts. */
export const insideDrafts = (directory: string, sessionId: string, environment?: Readonly<Record<string, string | undefined>>): string => {
	const root = draftsOfSession(sessionId, environment);
	/* A draft written before the station rename lives under the old root. */
	const preRename = draftsOfSession(sessionId, environment, stateRoot(environment ?? process.env, "context-drafts"));
	const isPreRename = resolve(directory).startsWith(`${preRename}${sep}`);
	return inside(isPreRename ? preRename : root, directory, `${directory} is not one of this Worker's drafts (under ${root}).`);
};

/** The order the daemon's digest walks paths in: UTF-16 code units, no locale (station-transfer.ts `comparePaths`). */
const codeUnitOrder = (left: string, right: string): number => {
	if (left < right) return -1;
	if (left > right) return 1;
	return 0;
};
const byPath = (left: { readonly path: string }, right: { readonly path: string }): number => codeUnitOrder(left.path, right.path);

/** The daemon's content identity for a tree (station-transfer.ts): a
 *  length-prefixed stream of sorted paths and bytes. Spelled here so a
 *  Worker's draft is digested exactly as the owner will digest it. */
export const digestTree = (files: readonly { readonly path: string; readonly bytes: Uint8Array }[]): string => {
	const digest = new Bun.CryptoHasher("sha256");
	digest.update("tend-context-transfer-v1\0");
	for (const file of [...files].sort(byPath)) {
		const path = Buffer.from(file.path, "utf8");
		digest.update(`${path.byteLength}:`);
		digest.update(path);
		digest.update(`${file.bytes.byteLength}:`);
		digest.update(file.bytes);
	}
	return digest.digest("hex");
};

/** Read a draft as the source filesystem will: every regular file under it,
 *  no symlink, no dot-name, no `.bak`, no `node_modules`; the manifest a
 *  remote source must declare and the digest the owner will compute. */
export const readDraft = async (directory: string): Promise<StationDraft> => {
	const collected: { path: string; bytes: Uint8Array }[] = [];
	let total = 0;
	const collect = async (path: string, relative: string): Promise<void> => {
		const bytes = await readFile(path);
		total += bytes.byteLength;
		if (collected.length >= MAXIMUM_FILES || total > MAXIMUM_BYTES) throw new Error(`The draft at ${directory} exceeds the source bounds (${MAXIMUM_FILES} files, ${MAXIMUM_BYTES} bytes).`);
		collected.push({ path: relative, bytes });
	};
	const visit = async (current: string, prefix: string): Promise<void> => {
		for (const name of (await readdir(current)).sort()) {
			if (!isPublishableName(name)) {
				throw new Error(`${join(current, name)} cannot be published: the name is one the source filesystem refuses (a dot-name, .bak, node_modules).`);
			}
			const path = join(current, name);
			const relative = prefix === "" ? name : `${prefix}/${name}`;
			const stat = await lstat(path);
			if (stat.isSymbolicLink()) throw new Error(`${path} cannot be published: it is a symlink. Copy what it points at into the draft.`);
			if (stat.isDirectory()) await visit(path, relative);
			else if (stat.isFile()) await collect(path, relative);
			else throw new Error(`${path} cannot be published: it is not a regular file.`);
		}
	};
	await visit(directory, "");
	if (!collected.some((file) => file.path === "tend.station.ts")) throw new Error(`The draft at ${directory} has no tend.station.ts.`);
	return draftOf(collected);
};

/** A tree's manifest, digest and encoded files from the bytes in hand — what `readDraft` answers for the same files on disk. */
export const draftOf = (collected: readonly { readonly path: string; readonly bytes: Uint8Array }[]): StationDraft => {
	const files = [...collected].sort(byPath);
	return {
		manifest: { version: 1, files: files.map((file) => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(file.bytes).digest("hex") })) },
		sourceDigest: digestTree(files),
		files: files.map((file) => ({ path: file.path, contents: Buffer.from(file.bytes).toString("base64") })),
	};
};

/** Lay the owner's files down as a fresh draft; whatever stood there is gone. */
export const writeDraft = async (directory: string, files: readonly StationDraftFile[]): Promise<void> => {
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true, mode: 0o700 });
	for (const file of files) {
		if (file.path.split("/").some((part) => !NAME.test(part))) throw new Error(`The owner's file ${JSON.stringify(file.path)} has a path the draft cannot hold.`);
		const target = join(directory, ...file.path.split("/"));
		await mkdir(dirname(target), { recursive: true, mode: 0o700 });
		await writeFile(target, Buffer.from(file.contents, "base64"), { mode: 0o600 });
	}
};
