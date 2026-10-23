import { chmod, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { assertPrivateDirectory, ensurePrivateDirectory } from "./private-state";
import { assertCheckout, readMetadata, readOwnedMetadata, standingAt, verifyOwnedClone, writeMetadata } from "./workspace-metadata";

export type WorkspaceStorage = {
	ensurePrivateDirectory: typeof ensurePrivateDirectory;
	assertPrivateDirectory: typeof assertPrivateDirectory;
	assertCheckout: typeof assertCheckout;
	standingAt: typeof standingAt;
	readMetadata: typeof readMetadata;
	readOwnedMetadata: typeof readOwnedMetadata;
	writeMetadata: typeof writeMetadata;
	verifyOwnedClone: typeof verifyOwnedClone;
	names(path: string): Promise<string[]>;
	directories(path: string): Promise<string[]>;
	createDirectory(path: string): Promise<void>;
	makePrivate(path: string): Promise<void>;
	move(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
	temporary(root: string, prefix: string): string;
	abandoned(root: string, olderThanMs: number): Promise<string[]>;
};

const TEMPORARY = /^\.[a-z0-9-]+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;

export const createWorkspaceStorage = (newId: () => string, now: () => number): WorkspaceStorage => {
	const held = new Set<string>();
	return {
		ensurePrivateDirectory,
		assertPrivateDirectory,
		assertCheckout,
		standingAt,
		readMetadata,
		readOwnedMetadata,
		writeMetadata,
		verifyOwnedClone,
		names: readdir,
		directories: async (path) => (await readdir(path, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name),
		createDirectory: async (path) => { await mkdir(path, { mode: 0o700 }); },
		makePrivate: (path) => chmod(path, 0o700),
		move: rename,
		remove: async (path) => {
			try { await rm(path, { recursive: true, force: true }); }
			finally { held.delete(path); }
		},
		temporary: (root, prefix) => {
			const path = join(root, `.${prefix}-${newId()}.tmp`);
			held.add(path);
			return path;
		},
		abandoned: async (root, olderThanMs) => {
			const cutoff = now() - olderThanMs;
			const abandoned: string[] = [];
			for (const name of (await readdir(root)).filter(name => TEMPORARY.test(name))) {
				const path = join(root, name);
				if (held.has(path)) continue;
				const info = await standingAt(path);
				if (info !== undefined && info.isDirectory() && info.mtimeMs <= cutoff) abandoned.push(path);
			}
			return abandoned;
		},
	};
};
