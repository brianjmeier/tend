import { chmod, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { assertPrivateDirectory, ensurePrivateDirectory } from "./private-state";
import { assertCheckout, readMetadata, readOwnedMetadata, standingAt, writeMetadata } from "./workspace-metadata";

export type WorkspaceStorage = {
	ensurePrivateDirectory: typeof ensurePrivateDirectory;
	assertPrivateDirectory: typeof assertPrivateDirectory;
	assertCheckout: typeof assertCheckout;
	standingAt: typeof standingAt;
	readMetadata: typeof readMetadata;
	readOwnedMetadata: typeof readOwnedMetadata;
	writeMetadata: typeof writeMetadata;
	names(path: string): Promise<string[]>;
	directories(path: string): Promise<string[]>;
	createDirectory(path: string): Promise<void>;
	makePrivate(path: string): Promise<void>;
	move(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
	temporary(root: string, prefix: string): string;
};

export const createWorkspaceStorage = (newId: () => string): WorkspaceStorage => ({
	ensurePrivateDirectory,
	assertPrivateDirectory,
	assertCheckout,
	standingAt,
	readMetadata,
	readOwnedMetadata,
	writeMetadata,
	names: readdir,
	directories: async (path) => (await readdir(path, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name),
	createDirectory: async (path) => { await mkdir(path, { mode: 0o700 }); },
	makePrivate: (path) => chmod(path, 0o700),
	move: rename,
	remove: (path) => rm(path, { recursive: true, force: true }),
	temporary: (root, prefix) => join(root, `.${prefix}-${newId()}.tmp`),
});
