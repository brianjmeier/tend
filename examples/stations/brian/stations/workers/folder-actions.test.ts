import { expect, test } from "bun:test";

import { folderActions } from "./folder-actions";
import { addFolder, fileWorker, NO_FOLDERS, type FolderRecord } from "./folders/worker-folders";

const worker = (slot: string, sessionId: string, supervisor: string | null = null) => ({
	slot,
	sessionId,
	role: "frontline" as const,
	origin: { kind: "user" as const },
	supervisor,
	root: slot,
	goal: slot,
	workspace: { mode: "conversation" as const },
});

const harness = (initial: FolderRecord) => {
	let record = initial;
	let writes = 0;
	let redraws = 0;
	const actions = folderActions({
		roster: { entries: async () => [worker("a", "sess-a"), worker("b", "sess-b")] },
		folders: {
			read: async () => record,
			update: async (change) => {
				writes += 1;
				record = change(record);
				return record;
			},
		},
		steward: () => false,
		redrawn: async () => { redraws += 1; },
		redrawing: (section) => ({ ...section, run: async (tend, input, ctx) => {
			const answer = await section.run(tend, input, ctx);
			redraws += 1;
			return answer;
		} }),
		now: () => Date.parse("2026-10-11T12:00:00.000Z"),
		newId: (() => { let id = 0; return () => `f${++id}`; })(),
	});
	return { actions: actions.actions, get record() { return record; }, get writes() { return writes; }, get redraws() { return redraws; } };
};

const ctx = { caller: { kind: "user" }, sessions: [] } as never;
const tend = {} as never;

test("fileWorkers applies a batch with one folder write and one redraw", async () => {
	const first = addFolder(NO_FOLDERS, "Deep", () => "deep");
	const second = addFolder(first.record, "Notes", () => "notes");
	const h = harness(second.record);
	const answer = await (h.actions.fileWorkers!.run as any)(tend, { filings: [
		{ workerId: "sess-a", folder: "deep" },
		{ workerId: "b", folder: "notes" },
	] }, ctx) as { filed: Array<{ slot: string; folder: string | null; place: number | null }> };
	expect(answer.filed).toEqual([{ slot: "a", folder: "deep", place: 0 }, { slot: "b", folder: "notes", place: 0 }]);
	expect(h.writes).toBe(1);
	expect(h.redraws).toBe(1);
});

test("newFolders creates or answers labels with one folder write and one redraw", async () => {
	const existing = addFolder(NO_FOLDERS, "Deep", () => "deep").record;
	const h = harness(existing);
	const answer = await (h.actions.newFolders!.run as any)(tend, { labels: ["Deep", "Notes"] }, ctx) as { folders: Array<{ id: string; label: string }> };
	expect(answer.folders).toEqual([{ id: "deep", label: "Deep" }, { id: "f1", label: "Notes" }]);
	expect(h.record.folders.map((folder) => folder.label)).toEqual(["Deep", "Notes"]);
	expect(h.writes).toBe(1);
	expect(h.redraws).toBe(1);
});

test("fileWorker still uses one write and one redraw", async () => {
	const first = addFolder(NO_FOLDERS, "Deep", () => "deep");
	const h = harness(first.record);
	await (h.actions.fileWorker!.run as any)(tend, { workerId: "a", folder: "deep" }, ctx);
	expect(fileWorker(first.record, "a", "deep", "2026-10-11T12:00:00.000Z").filed.a?.folder).toBe("deep");
	expect(h.writes).toBe(1);
	expect(h.redraws).toBe(1);
});
