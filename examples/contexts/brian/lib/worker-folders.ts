import { randomUUID } from "node:crypto";

import {
	ensurePrivateDirectory,
	readPrivateJson,
	stateRoot,
	writePrivateJson,
} from "./private-state";

/**
 * The folders Workers are filed in — the record, and the arithmetic over it.
 *
 * Filing is a decision about the work, not about drawing: it has to survive a
 * restart, reach the phone, and be respected by the loop that redraws the
 * page. So it lives here, in this context's own private state, exactly like
 * the roster — and nothing about it reaches Tend core, which has never heard
 * of a folder (concepts.md: grouping is the user's).
 *
 * Everything except `createFolderStore` is pure over the record, so every
 * rule below is a test and the view can compute the same plates the context
 * does.
 */

export type FolderSort = "manual" | "name" | "newest" | "active" | "state";

export const FOLDER_SORTS: readonly FolderSort[] = ["manual", "name", "newest", "active", "state"];

export const SORT_LABEL: Readonly<Record<FolderSort, string>> = {
	manual: "Manual",
	name: "Name",
	newest: "Newest",
	active: "Last active",
	state: "State",
};

export type WorkerFolder = { readonly id: string; readonly label: string };

/** One Worker's filing, by its durable slot. */
export type Filing = {
	readonly folder: string;
	/** Its place inside that folder — 0-based, renumbered on every move. */
	readonly place: number;
	/** When the page last saw this Worker, so a filing can be forgotten. */
	readonly lastSeen: string;
};

export type FolderRecord = {
	/** In the order the plates stand. */
	readonly folders: readonly WorkerFolder[];
	readonly filed: Readonly<Record<string, Filing>>;
	readonly sort: Readonly<Record<string, FolderSort>>;
	/**
	 * How the page is grouped right now — the page's own control, kept here
	 * because the SIDEBAR follows it (one choice, not two), and the sidebar
	 * is drawn from what the context publishes rather than from the view's
	 * own state. A plain string: what the groupings ARE is the view's, and
	 * this record only carries the answer.
	 */
	readonly grouping?: string;
};

export const NO_FOLDERS: FolderRecord = { folders: [], filed: {}, sort: {} };

/** The shelf's bounds — an agent writes here too, and a loop that files in
 *  error must not be able to shred the record. */
export const FOLDER_LIMIT = 64;
export const FOLDER_LABEL_MAX = 60;
/** A filing nobody has seen for this long is forgotten (archive → restore
 *  keeps a Worker's folder; a deleted one does not haunt the record). */
export const FILING_MEMORY_DAYS = 30;

const MAX_BYTES = 256 * 1024;
const STATE_ERROR = "The Workers folder record is not owned state.";
const SHAPE_ERROR = "The Workers folder record is not readable.";

/* ————— labels ————— */

/** A label as the record keeps it: one line, trimmed, bounded. Agents write
 *  these, so the bound is enforced here and not at the call site. */
export const boundedLabel = (raw: string): string => {
	const label = raw.replace(/\s+/gu, " ").trim();
	if (label.length === 0) throw new Error("A folder needs a name.");
	return label.length <= FOLDER_LABEL_MAX ? label : `${label.slice(0, FOLDER_LABEL_MAX - 1).trimEnd()}…`;
};

const sameLabel = (left: string, right: string): boolean =>
	left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0;

/* ————— the folders ————— */

export const addFolder = (
	record: FolderRecord,
	rawLabel: string,
	createId: () => string = randomUUID,
): { readonly record: FolderRecord; readonly folder: WorkerFolder } => {
	const label = boundedLabel(rawLabel);
	const standing = record.folders.find((folder) => sameLabel(folder.label, label));
	/* The same name twice is the folder you already have, not a second one:
	   an agent asking for "Deep links" means the shelf's "Deep links". */
	if (standing !== undefined) return { record, folder: standing };
	if (record.folders.length >= FOLDER_LIMIT) {
		throw new Error(`There is room for ${FOLDER_LIMIT} folders; remove one first.`);
	}
	const folder = { id: createId(), label };
	return { record: { ...record, folders: [...record.folders, folder] }, folder };
};

export const renameFolder = (record: FolderRecord, id: string, rawLabel: string): FolderRecord => {
	const label = boundedLabel(rawLabel);
	if (!record.folders.some((folder) => folder.id === id)) throw new Error("No such folder.");
	if (record.folders.some((folder) => folder.id !== id && sameLabel(folder.label, label))) {
		throw new Error(`There is already a folder called “${label}”.`);
	}
	return { ...record, folders: record.folders.map((folder) => (folder.id === id ? { ...folder, label } : folder)) };
};

/** Remove a folder: its Workers come back to Unfiled — never archived,
 *  never killed. A folder is a place, not a container of lives. */
export const removeFolder = (record: FolderRecord, id: string): FolderRecord => {
	if (!record.folders.some((folder) => folder.id === id)) throw new Error("No such folder.");
	const filed = Object.fromEntries(
		Object.entries(record.filed).filter(([, filing]) => filing.folder !== id),
	);
	const { [id]: _dropped, ...sort } = record.sort;
	return { folders: record.folders.filter((folder) => folder.id !== id), filed, sort };
};

/** The plates dragged into an order. Unknown ids are ignored; folders the
 *  caller did not name keep their order, after the ones it did. */
export const orderFolders = (record: FolderRecord, ids: readonly string[]): FolderRecord => {
	const named = ids.flatMap((id) => record.folders.filter((folder) => folder.id === id));
	const rest = record.folders.filter((folder) => !named.includes(folder));
	return { ...record, folders: [...named, ...rest] };
};

export const folderSort = (record: FolderRecord, id: string): FolderSort => record.sort[id] ?? "newest";

export const sortFolder = (record: FolderRecord, id: string, by: FolderSort): FolderRecord => {
	if (!record.folders.some((folder) => folder.id === id)) throw new Error("No such folder.");
	return { ...record, sort: { ...record.sort, [id]: by } };
};

/* ————— filing ————— */

/** The slots a folder holds, in their kept order. */
export const slotsIn = (record: FolderRecord, folder: string): readonly string[] =>
	Object.entries(record.filed)
		.filter(([, filing]) => filing.folder === folder)
		.sort(([, left], [, right]) => left.place - right.place)
		.map(([slot]) => slot);

/**
 * File one Worker. `folder` null takes it back to Unfiled.
 *
 * `before` is the carry's whole answer: the slot it lands above, `null` for
 * the end, and ABSENT for a filing with no place in mind (an agent naming a
 * folder, a menu). A filing with a place is a decision about order, so it
 * puts that folder on Manual; one without leaves the folder's sort alone.
 */
export const fileWorker = (
	record: FolderRecord,
	slot: string,
	folder: string | null,
	before?: string | null,
	now: () => string = () => new Date().toISOString(),
): FolderRecord => {
	if (folder === null) {
		const { [slot]: _unfiled, ...filed } = record.filed;
		return { ...record, filed };
	}
	if (!record.folders.some((candidate) => candidate.id === folder)) throw new Error("No such folder.");
	const order = slotsIn(record, folder).filter((held) => held !== slot);
	const at = before === undefined || before === null ? order.length : order.indexOf(before);
	const placed = [...order.slice(0, at < 0 ? order.length : at), slot, ...order.slice(at < 0 ? order.length : at)];
	const lastSeen = record.filed[slot]?.lastSeen ?? now();
	const filed: Record<string, Filing> = { ...record.filed };
	placed.forEach((held, place) => {
		filed[held] = { folder, place, lastSeen: held === slot ? lastSeen : (filed[held]?.lastSeen ?? lastSeen) };
	});
	return {
		...record,
		filed,
		...(before === undefined ? {} : { sort: { ...record.sort, [folder]: "manual" as const } }),
	};
};

/** How the page is grouped, as the record carries it. */
export const groupWorkersBy = (record: FolderRecord, grouping: string): FolderRecord =>
	record.grouping === grouping ? record : { ...record, grouping };

/** Stamp what the page can see and forget what it has not seen in a month. */
export const prune = (
	record: FolderRecord,
	seen: readonly string[],
	now: Date = new Date(),
): FolderRecord => {
	const here = new Set(seen);
	const stamp = now.toISOString();
	const oldest = now.getTime() - FILING_MEMORY_DAYS * 24 * 60 * 60 * 1000;
	const filed: Record<string, Filing> = {};
	for (const [slot, filing] of Object.entries(record.filed)) {
		if (here.has(slot)) {
			filed[slot] = { ...filing, lastSeen: stamp };
			continue;
		}
		const last = Date.parse(filing.lastSeen);
		if (!Number.isNaN(last) && last >= oldest) filed[slot] = filing;
	}
	return { ...record, filed };
};

/* ————— the record as it is read back ————— */

const isFolder = (value: unknown): value is WorkerFolder =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as WorkerFolder).id === "string" &&
	typeof (value as WorkerFolder).label === "string";

const isFiling = (value: unknown): value is Filing =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as Filing).folder === "string" &&
	typeof (value as Filing).place === "number" &&
	typeof (value as Filing).lastSeen === "string";

/** What was read off disk, believed only where it is well formed: a record
 *  half-written by an older build costs a filing, never the page. */
export const folderRecordOf = (value: unknown): FolderRecord => {
	if (typeof value !== "object" || value === null) return NO_FOLDERS;
	const held = value as Partial<FolderRecord>;
	const folders = Array.isArray(held.folders) ? held.folders.filter(isFolder).slice(0, FOLDER_LIMIT) : [];
	const known = new Set(folders.map((folder) => folder.id));
	const filed = Object.fromEntries(
		Object.entries(held.filed ?? {}).filter(
			([, filing]) => isFiling(filing) && known.has((filing as Filing).folder),
		) as [string, Filing][],
	);
	const sort = Object.fromEntries(
		Object.entries(held.sort ?? {}).filter(
			([id, by]) => known.has(id) && FOLDER_SORTS.includes(by as FolderSort),
		) as [string, FolderSort][],
	);
	return {
		folders,
		filed,
		sort,
		...(typeof held.grouping === "string" && held.grouping.length > 0 ? { grouping: held.grouping } : {}),
	};
};

/* ————— the store ————— */

export type FolderStore = {
	read(): Promise<FolderRecord>;
	/** One writer: every change is applied in turn over the record on disk. */
	update(change: (record: FolderRecord) => FolderRecord): Promise<FolderRecord>;
};

/**
 * The record on disk, under `$XDG_STATE_HOME/tend/<namespace>/folders.json`
 * with the rest of this context's private state. Reads are cached for the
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
			stateError: STATE_ERROR,
			shapeError: SHAPE_ERROR,
		});
		return folderRecordOf(value);
	};

	const read = (): Promise<FolderRecord> => (held ??= load());

	return {
		read,
		update: (change) => {
			const next = writing.then(async () => {
				const record = change(await read());
				await ensurePrivateDirectory(directory, STATE_ERROR);
				await writePrivateJson(directory, "folders.json", record);
				held = Promise.resolve(record);
				return record;
			});
			writing = next.catch(() => {});
			return next;
		},
	};
};
