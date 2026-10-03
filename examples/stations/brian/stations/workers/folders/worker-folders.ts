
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

export type Filing = {
	readonly folder: string;
	readonly place: number;
	readonly lastSeen: string;
};

export type FolderRecord = {
	readonly folders: readonly WorkerFolder[];
	readonly filed: Readonly<Record<string, Filing>>;
	readonly sort: Readonly<Record<string, FolderSort>>;
	readonly grouping?: string;
};

export const NO_FOLDERS: FolderRecord = { folders: [], filed: {}, sort: {} };

export const FOLDER_LIMIT = 64;
export const FOLDER_LABEL_MAX = 60;
export const FILING_MEMORY_DAYS = 30;


export const boundedLabel = (raw: string): string => {
	const label = raw.replace(/\s+/gu, " ").trim();
	if (label.length === 0) throw new Error("A folder needs a name.");
	return label.length <= FOLDER_LABEL_MAX ? label : `${label.slice(0, FOLDER_LABEL_MAX - 1).trimEnd()}…`;
};

export const sameLabel = (left: string, right: string): boolean =>
	left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0;

const folderIn = (record: FolderRecord, id: string): WorkerFolder => {
	const folder = record.folders.find((candidate) => candidate.id === id);
	if (folder === undefined) throw new Error("No such folder.");
	return folder;
};


export const addFolder = (
	record: FolderRecord,
	rawLabel: string,
	createId: () => string,
): { readonly record: FolderRecord; readonly folder: WorkerFolder } => {
	const label = boundedLabel(rawLabel);
	const standing = record.folders.find((folder) => sameLabel(folder.label, label));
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

export const removeFolder = (record: FolderRecord, id: string): FolderRecord => {
	folderIn(record, id);
	const filed = Object.fromEntries(
		Object.entries(record.filed).filter(([, filing]) => filing.folder !== id),
	);
	return { ...record, folders: record.folders.filter((folder) => folder.id !== id), filed, sort: omit(record.sort, id) };
};

export const orderFolders = (record: FolderRecord, ids: readonly string[]): FolderRecord => {
	const named = [...new Set(ids)].flatMap((id) => record.folders.filter((folder) => folder.id === id));
	const rest = record.folders.filter((folder) => !named.includes(folder));
	return { ...record, folders: [...named, ...rest] };
};

export const folderSort = (record: FolderRecord, id: string): FolderSort => record.sort[id] ?? "newest";

export const sortFolder = (record: FolderRecord, id: string, by: FolderSort): FolderRecord => {
	folderIn(record, id);
	return { ...record, sort: { ...record.sort, [id]: by } };
};


export const slotsIn = (record: FolderRecord, folder: string): readonly string[] =>
	Object.entries(record.filed)
		.filter(([, filing]) => filing.folder === folder)
		.sort(([, left], [, right]) => left.place - right.place)
		.map(([slot]) => slot);

const placeOf = (order: readonly string[], before: string | null | undefined): number => {
	const above = before === undefined || before === null ? -1 : order.indexOf(before);
	return above < 0 ? order.length : above;
};

export const fileWorker = (
	record: FolderRecord,
	slot: string,
	folder: string | null,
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

export const groupWorkersBy = (record: FolderRecord, grouping: string): FolderRecord =>
	record.grouping === grouping ? record : { ...record, grouping };

export const FILING_STAMP_HOURS = 24;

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


const isFolder = (value: unknown): value is WorkerFolder =>
	isRecord(value) && typeof value.id === "string" && typeof value.label === "string";

const isFiling = (value: unknown): value is Filing =>
	isRecord(value) && typeof value.folder === "string" && typeof value.place === "number" && typeof value.lastSeen === "string";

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
