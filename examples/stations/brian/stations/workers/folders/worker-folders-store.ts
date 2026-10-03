import { randomUUID } from "node:crypto";

import {
	ensurePrivateDirectory,
	readPrivateJson,
	stateRoot,
	writePrivateJson,
} from "../lib/private-state";
import { folderRecordOf, type FolderRecord } from "./worker-folders";


const MAX_BYTES = 256 * 1024;
export const FOLDER_STATE_ERROR = "The Workers folder record is not owned state.";
export const FOLDER_SHAPE_ERROR = "The Workers folder record is not readable.";

export const createFolderId = (): string => randomUUID();

export type FolderStore = {
	read(): Promise<FolderRecord>;
	update(change: (record: FolderRecord) => FolderRecord): Promise<FolderRecord>;
};

export const createFolderStore = ({
	namespace,
	environment,
}: {
	readonly namespace: string;
	readonly environment: Readonly<Record<string, string | undefined>>;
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
