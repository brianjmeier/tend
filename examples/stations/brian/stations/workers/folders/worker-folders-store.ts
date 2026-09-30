import { randomUUID } from "node:crypto";

import {
	ensurePrivateDirectory,
	readPrivateJson,
	stateRoot,
	writePrivateJson,
} from "../lib/private-state";
import { folderRecordOf, type FolderRecord } from "./worker-folders";

/**
 * The folder record on disk — the half of `worker-folders.ts` that touches
 * the filesystem, kept apart because the view imports the other half and a
 * view renders in the browser.
 */

const MAX_BYTES = 256 * 1024;
export const FOLDER_STATE_ERROR = "The Workers folder record is not owned state.";
export const FOLDER_SHAPE_ERROR = "The Workers folder record is not readable.";

/** A folder's identity, where one is being made. */
export const createFolderId = (): string => randomUUID();

export type FolderStore = {
	read(): Promise<FolderRecord>;
	/** One writer: every change is applied in turn over the record on disk. */
	update(change: (record: FolderRecord) => FolderRecord): Promise<FolderRecord>;
};

/**
 * The record on disk, under `$XDG_STATE_HOME/tend/<namespace>/folders.json`
 * with the rest of this station's private state. Reads are cached for the
 * activation; writes are serialized through one chain and land whole.
 */
export const createFolderStore = ({
	namespace,
	environment = process.env,
}: {
	readonly namespace: string;
	readonly environment?: Readonly<Record<string, string | undefined>>;
}): FolderStore => {
	const directory = stateRoot(environment, namespace);
	let held: Promise<FolderRecord> | undefined;
	let writing: Promise<unknown> = Promise.resolve();

	const load = async (): Promise<FolderRecord> => {
		const value = await readPrivateJson(`${directory}/folders.json`, {
			maxBytes: MAX_BYTES,
			stateError: FOLDER_STATE_ERROR,
			shapeError: FOLDER_SHAPE_ERROR,
		});
		return folderRecordOf(value);
	};

	/* A read that failed is not kept: the next read asks the disk again, so
	   a record put right recovers without a restart. */
	const read = (): Promise<FolderRecord> => {
		if (held !== undefined) return held;
		const loading = load();
		held = loading;
		loading.catch(() => {
			if (held === loading) held = undefined;
		});
		return loading;
	};

	return {
		read,
		update: (change) => {
			const next = writing.then(async () => {
				const record = change(await read());
				await ensurePrivateDirectory(directory, FOLDER_STATE_ERROR);
				await writePrivateJson(directory, "folders.json", record);
				held = Promise.resolve(record);
				return record;
			});
			writing = next.catch(() => {});
			return next;
		},
	};
};
