/**
 * The folders Workers are filed in — the record, and the arithmetic over it.
 *
 * Filing is a decision about the work, not about drawing: it has to survive a
 * restart, reach the phone, and be respected by the loop that redraws the
 * page. So it lives here, in this station's own private state, exactly like
 * the roster — and nothing about it reaches Tend core, which has never heard
 * of a folder (concepts.md: grouping is the user's).
 *
 * Everything here is pure over the record and node-free: the VIEW reads the
 * same module to draw the same plates, and a view renders in the browser
 * (the station's own store lives in `worker-folders-store.ts`).
 */

import { isRecord, omit } from "../lib/decode";

export type FolderSort = "manual" | "name" | "newest" | "active" | "state";

export const FOLDER_SORTS: readonly FolderSort[] = ["manual", "name", "newest", "active", "state"];

const isFolderSort = (value: unknown): value is FolderSort => FOLDER_SORTS.includes(value as FolderSort);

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
	 * is drawn from what the station publishes rather than from the view's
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

/* ————— labels ————— */

/** A label as the record keeps it: one line, trimmed, bounded. Agents write
 *  these, so the bound is enforced here and not at the call site. */
export const boundedLabel = (raw: string): string => {
	const label = raw.replace(/\s+/gu, " ").trim();
	if (label.length === 0) throw new Error("A folder needs a name.");
	return label.length <= FOLDER_LABEL_MAX ? label : `${label.slice(0, FOLDER_LABEL_MAX - 1).trimEnd()}…`;
};

export const sameLabel = (left: string, right: string): boolean =>
	left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0;

/** The folder on the shelf by id, or the refusal every verb speaks. */
const folderIn = (record: FolderRecord, id: string): WorkerFolder => {
	const folder = record.folders.find((candidate) => candidate.id === id);
	if (folder === undefined) throw new Error("No such folder.");
	return folder;
};

/* ————— the folders ————— */

export const addFolder = (
	record: FolderRecord,
	rawLabel: string,
	/** The record is pure, so identity comes from the caller — the store
	 *  hands it `randomUUID`; a test hands it a counter. */
	createId: () => string,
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
	folderIn(record, id);
	if (record.folders.some((folder) => folder.id !== id && sameLabel(folder.label, label))) {
		throw new Error(`There is already a folder called “${label}”.`);
	}
	return { ...record, folders: record.folders.map((folder) => (folder.id === id ? { ...folder, label } : folder)) };
};

/** Remove a folder: its Workers come back to Unfiled — never archived,
 *  never killed. A folder is a place, not a container of lives. */
export const removeFolder = (record: FolderRecord, id: string): FolderRecord => {
	folderIn(record, id);
	const filed = Object.fromEntries(
		Object.entries(record.filed).filter(([, filing]) => filing.folder !== id),
	);
	return { ...record, folders: record.folders.filter((folder) => folder.id !== id), filed, sort: omit(record.sort, id) };
};

/** The plates dragged into an order. Unknown ids are ignored; folders the
 *  caller did not name keep their order, after the ones it did. */
export const orderFolders = (record: FolderRecord, ids: readonly string[]): FolderRecord => {
	/* An id named twice is still one folder. */
	const named = [...new Set(ids)].flatMap((id) => record.folders.filter((folder) => folder.id === id));
	const rest = record.folders.filter((folder) => !named.includes(folder));
	return { ...record, folders: [...named, ...rest] };
};

export const folderSort = (record: FolderRecord, id: string): FolderSort => record.sort[id] ?? "newest";

export const sortFolder = (record: FolderRecord, id: string, by: FolderSort): FolderRecord => {
	folderIn(record, id);
	return { ...record, sort: { ...record.sort, [id]: by } };
};

/* ————— filing ————— */

/** The slots a folder holds, in their kept order. */
export const slotsIn = (record: FolderRecord, folder: string): readonly string[] =>
	Object.entries(record.filed)
		.filter(([, filing]) => filing.folder === folder)
		.sort(([, left], [, right]) => left.place - right.place)
		.map(([slot]) => slot);

/** Where a slot lands in a folder's order: above `before`, or last when
 *  `before` is null, absent, or no longer in the folder. */
const placeOf = (order: readonly string[], before: string | null | undefined): number => {
	const above = before === undefined || before === null ? -1 : order.indexOf(before);
	return above < 0 ? order.length : above;
};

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
	/** The instant as an ISO stamp: when the page last saw the Workers it files. */
	seenAt: string,
	before?: string | null,
): FolderRecord => {
	if (folder === null) return { ...record, filed: omit(record.filed, slot) };
	folderIn(record, folder);
	const order = slotsIn(record, folder).filter((held) => held !== slot);
	const at = placeOf(order, before);
	const placed = [...order.slice(0, at), slot, ...order.slice(at)];
	const seen = seenAt;
	const filed: Record<string, Filing> = { ...record.filed };
	placed.forEach((held, place) => {
		filed[held] = { folder, place, lastSeen: filed[held]?.lastSeen ?? seen };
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

/** How stale a stamp may get before it is worth rewriting the record: a
 *  filing's clock only has to be accurate to the month it is pruned by. */
export const FILING_STAMP_HOURS = 24;

/** Stamp what the page can see and forget what it has not seen in a month.
 *  A stamp younger than `FILING_STAMP_HOURS` is left alone, so the loop's
 *  sweep is a no-op on almost every tick. */
export const prune = (
	record: FolderRecord,
	seen: readonly string[],
	now: Date,
): FolderRecord => {
	const here = new Set(seen);
	const stamp = now.toISOString();
	const oldest = now.getTime() - FILING_MEMORY_DAYS * 24 * 60 * 60 * 1000;
	const fresh = now.getTime() - FILING_STAMP_HOURS * 60 * 60 * 1000;
	const isStale = (filing: Filing): boolean => {
		const last = Date.parse(filing.lastSeen);
		return Number.isNaN(last) || last < fresh;
	};
	const isRemembered = (filing: Filing): boolean => {
		const last = Date.parse(filing.lastSeen);
		return !Number.isNaN(last) && last >= oldest;
	};
	const stamped = (filing: Filing): Filing => (isStale(filing) ? { ...filing, lastSeen: stamp } : filing);
	const filed = Object.fromEntries(
		Object.entries(record.filed).flatMap(([slot, filing]): [string, Filing][] => {
			if (here.has(slot)) return [[slot, stamped(filing)]];
			return isRemembered(filing) ? [[slot, filing]] : [];
		}),
	);
	return { ...record, filed };
};

/* ————— the record as it is read back ————— */

const isFolder = (value: unknown): value is WorkerFolder =>
	isRecord(value) && typeof value.id === "string" && typeof value.label === "string";

const isFiling = (value: unknown): value is Filing =>
	isRecord(value) && typeof value.folder === "string" && typeof value.place === "number" && typeof value.lastSeen === "string";

/** What was read off disk, believed only where it is well formed: a record
 *  half-written by an older build costs a filing, never the page. */
const entriesOf = (value: unknown): [string, unknown][] => (isRecord(value) ? Object.entries(value) : []);

export const folderRecordOf = (value: unknown): FolderRecord => {
	if (!isRecord(value)) return NO_FOLDERS;
	const folders = Array.isArray(value.folders) ? value.folders.filter(isFolder).slice(0, FOLDER_LIMIT) : [];
	const known = new Set(folders.map((folder) => folder.id));
	const filed = Object.fromEntries(
		entriesOf(value.filed).filter((entry): entry is [string, Filing] => isFiling(entry[1]) && known.has(entry[1].folder)),
	);
	const sort = Object.fromEntries(
		entriesOf(value.sort).filter((entry): entry is [string, FolderSort] => known.has(entry[0]) && isFolderSort(entry[1])),
	);
	return {
		folders,
		filed,
		sort,
		...(typeof value.grouping === "string" && value.grouping.length > 0 ? { grouping: value.grouping } : {}),
	};
};
