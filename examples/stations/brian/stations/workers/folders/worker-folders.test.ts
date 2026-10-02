import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFolderStore, FOLDER_SHAPE_ERROR } from "./worker-folders-store";
import {
	addFolder,
	boundedLabel,
	fileWorker,
	FOLDER_LABEL_MAX,
	FOLDER_LIMIT,
	folderRecordOf,
	folderSort,
	NO_FOLDERS,
	orderFolders,
	prune,
	removeFolder,
	renameFolder,
	slotsIn,
	sortFolder,
	type FolderRecord,
} from "./worker-folders";

/** A record with two folders, built the way every caller builds one. */
const shelf = (): { record: FolderRecord; deep: string; notes: string } => {
	let ids = 0;
	const first = addFolder(NO_FOLDERS, "Deep links", () => `f${++ids}`);
	const second = addFolder(first.record, "Notifications", () => `f${++ids}`);
	return { record: second.record, deep: first.folder.id, notes: second.folder.id };
};

/** The instant the page saw the Workers it files, in every test here. */
const AT = "2026-10-02T12:00:00.000Z";

describe("the shelf", () => {
	test("a label is one line, trimmed and bounded", () => {
		expect(boundedLabel("  Deep   links \n")).toBe("Deep links");
		expect(boundedLabel("x".repeat(200)).length).toBe(FOLDER_LABEL_MAX);
		expect(() => boundedLabel("   ")).toThrow("A folder needs a name.");
	});

	test("the same name twice is the folder you already have", () => {
		const { record, deep } = shelf();
		const again = addFolder(record, "deep links", () => "f-never");
		expect(again.folder.id).toBe(deep);
		expect(again.record.folders).toHaveLength(2);
	});

	test("the shelf is capped, so a looping agent cannot shred it", () => {
		let record = NO_FOLDERS;
		for (let at = 0; at < FOLDER_LIMIT; at += 1) record = addFolder(record, `folder ${at}`, () => `f${at}`).record;
		expect(() => addFolder(record, "one more", () => "f-extra")).toThrow(`room for ${FOLDER_LIMIT} folders`);
	});

	test("renaming refuses a name another folder already wears", () => {
		const { record, deep } = shelf();
		expect(renameFolder(record, deep, "Deep links v2").folders[0]!.label).toBe("Deep links v2");
		expect(() => renameFolder(record, deep, "Notifications")).toThrow("already a folder");
		expect(() => renameFolder(record, "nope", "x")).toThrow("No such folder.");
	});

	test("removing a folder unfiles its Workers and never touches their lives", () => {
		const { record, deep, notes } = shelf();
		const filed = fileWorker(fileWorker(record, "w1", deep, AT), "w2", notes, AT);
		const after = removeFolder(filed, deep);
		expect(after.folders.map((folder) => folder.id)).toEqual([notes]);
		expect(after.filed.w1).toBeUndefined();
		expect(after.filed.w2?.folder).toBe(notes);
	});

	test("the plates keep the order they were dragged into", () => {
		const { record, deep, notes } = shelf();
		expect(orderFolders(record, [notes]).folders.map((folder) => folder.label)).toEqual([
			"Notifications",
			"Deep links",
		]);
		expect(orderFolders(record, ["ghost"]).folders).toEqual(record.folders);
	});
});

describe("filing", () => {
	test("a Worker lands above the row it was dropped on, and the folder turns Manual", () => {
		const { record, deep } = shelf();
		const filed = fileWorker(fileWorker(fileWorker(record, "a", deep, AT), "b", deep, AT), "c", deep, AT, "a");
		expect(slotsIn(filed, deep)).toEqual(["c", "a", "b"]);
		expect(folderSort(filed, deep)).toBe("manual");
	});

	test("a drop at the end lands last; a filing with no place in mind leaves the sort alone", () => {
		const { record, deep } = shelf();
		const withPlace = fileWorker(fileWorker(record, "a", deep, AT), "b", deep, AT, null);
		expect(slotsIn(withPlace, deep)).toEqual(["a", "b"]);
		expect(folderSort(withPlace, deep)).toBe("manual");
		const named = fileWorker(sortFolder(record, deep, "name"), "a", deep, AT);
		expect(folderSort(named, deep)).toBe("name");
	});

	test("filing null takes a Worker back to Unfiled", () => {
		const { record, deep } = shelf();
		const filed = fileWorker(record, "a", deep, AT);
		expect(fileWorker(filed, "a", null, AT).filed.a).toBeUndefined();
	});

	test("a folder that does not exist refuses", () => {
		expect(() => fileWorker(NO_FOLDERS, "a", "ghost", AT)).toThrow("No such folder.");
		expect(() => sortFolder(NO_FOLDERS, "ghost", "name")).toThrow("No such folder.");
	});

	test("a filing is kept while the page can see it and forgotten a month after it cannot", () => {
		const { record, deep } = shelf();
		const filed = fileWorker(fileWorker(record, "here", deep, AT), "gone", deep, AT);
		const later = new Date(Date.parse(filed.filed.here!.lastSeen) + 40 * 24 * 60 * 60 * 1000);
		const pruned = prune(filed, ["here"], later);
		expect(pruned.filed.here?.lastSeen).toBe(later.toISOString());
		expect(pruned.filed.gone).toBeUndefined();
		/* Archived one afternoon and restored the next: still filed. */
		const soon = new Date(Date.parse(filed.filed.here!.lastSeen) + 24 * 60 * 60 * 1000);
		expect(prune(filed, ["here"], soon).filed.gone?.folder).toBe(deep);
	});
});

describe("the record as it is read back", () => {
	test("nonsense is not believed, and a filing without its folder is dropped", () => {
		expect(folderRecordOf(null)).toEqual(NO_FOLDERS);
		expect(folderRecordOf("{}")).toEqual(NO_FOLDERS);
		const half = folderRecordOf({
			folders: [{ id: "f1", label: "Deep links" }, { id: 7 }],
			filed: { a: { folder: "f1", place: 0, lastSeen: "2026-09-01T00:00:00.000Z" }, b: { folder: "gone", place: 0, lastSeen: "x" } },
			sort: { f1: "name", gone: "manual", f2: "loud" },
		});
		expect(half.folders).toEqual([{ id: "f1", label: "Deep links" }]);
		expect(Object.keys(half.filed)).toEqual(["a"]);
		expect(half.sort).toEqual({ f1: "name" });
	});
});

describe("the record on disk", () => {
	test("it is written whole, read back, and every write lands in turn", async () => {
		const home = await mkdtemp(join(tmpdir(), "tend-folders-"));
		try {
			const store = createFolderStore({ namespace: "workers", environment: { XDG_STATE_HOME: home } });
			expect(await store.read()).toEqual(NO_FOLDERS);
			const made = await store.update((record) => addFolder(record, "Deep links", () => "f1").record);
			expect(made.folders).toEqual([{ id: "f1", label: "Deep links" }]);
			/* Three hands at once — the last one still sees the first two. */
			await Promise.all([
				store.update((record) => fileWorker(record, "a", "f1", AT)),
				store.update((record) => fileWorker(record, "b", "f1", AT)),
				store.update((record) => fileWorker(record, "c", "f1", AT)),
			]);
			expect(slotsIn(await store.read(), "f1")).toEqual(["a", "b", "c"]);
			const written = JSON.parse(await readFile(join(home, "tend", "workers", "folders.json"), "utf8")) as unknown;
			expect(slotsIn(folderRecordOf(written), "f1")).toEqual(["a", "b", "c"]);
			/* A second reader of the same file sees what the first wrote. */
			const other = createFolderStore({ namespace: "workers", environment: { XDG_STATE_HOME: home } });
			expect((await other.read()).folders).toEqual([{ id: "f1", label: "Deep links" }]);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});

describe("the record on disk", () => {
	test("a read that failed is asked again: a record made readable recovers without a restart", async () => {
		const home = await mkdtemp(join(tmpdir(), "tend-folders-"));
		try {
			const path = join(home, "tend", "workers", "folders.json");
			await mkdir(join(home, "tend", "workers"), { recursive: true, mode: 0o700 });
			await writeFile(path, "{ not json", { mode: 0o600 });
			const store = createFolderStore({ namespace: "workers", environment: { XDG_STATE_HOME: home } });
			await expect(store.read()).rejects.toThrow(FOLDER_SHAPE_ERROR);
			await writeFile(path, JSON.stringify({ folders: [{ id: "f1", label: "Deep links" }], filed: {}, sort: {} }), { mode: 0o600 });
			expect((await store.read()).folders).toEqual([{ id: "f1", label: "Deep links" }]);
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});

describe("what the review found", () => {
	test("removing a folder keeps everything else the record carries", () => {
		const { record, deep } = shelf();
		const grouped = { ...record, grouping: "folder" };
		expect(removeFolder(grouped, deep).grouping).toBe("folder");
	});

	test("a folder named twice in an order is still one folder", () => {
		const { record, deep, notes } = shelf();
		expect(orderFolders(record, [notes, notes, deep]).folders.map((folder) => folder.id)).toEqual([notes, deep]);
	});

	test("a sweep restamps at most daily, so the loop rewrites nothing on most ticks", () => {
		const { record, deep } = shelf();
		const filed = fileWorker(record, "here", deep, AT);
		const soon = new Date(Date.parse(filed.filed.here!.lastSeen) + 60 * 60 * 1000);
		expect(prune(filed, ["here"], soon)).toEqual(filed);
		const tomorrow = new Date(Date.parse(filed.filed.here!.lastSeen) + 30 * 60 * 60 * 1000);
		expect(prune(filed, ["here"], tomorrow).filed.here!.lastSeen).toBe(tomorrow.toISOString());
	});
});
