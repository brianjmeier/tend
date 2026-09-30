import { expect, test } from "bun:test";

import { createWorkerDrafts, type DraftTend } from "./worker-drafts";
import type { RosterEntry } from "./worker-roster";
import type { WorkerSession } from "./worker-tend";

const draft = (slot: string, sessionId?: string): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: "New worker", provisional: true,
	launch: { workspace: { mode: "conversation" }, interactive: true },
	...(sessionId === undefined ? {} : { sessionId }),
});

const world = (seed: RosterEntry[], now?: () => number) => {
	let entries = seed;
	const calls: string[] = [];
	const discardedPending: string[] = [];
	const tend: DraftTend = {
		sessions: {
			archive: async (id) => { calls.push(`archive ${id}`); },
			delete: async (id) => { calls.push(`delete ${id}`); },
			show: async (id) => { calls.push(`show ${id}`); },
			rename: async (id, identity) => { calls.push(`rename ${id} ${identity.displayName} | ${identity.subtitle}`); },
			draft: async ({ id, draft: words }) => { calls.push(`draft ${id} ${words}`); },
		},
	};
	const drafts = createWorkerDrafts({
		roster: {
			entries: async () => entries,
			mutate: async (change) => { const next = change(entries); entries = next.entries; return next.result; },
			patch: async (slot, change) => { entries = entries.map((row) => (row.slot === slot ? change(row) : row)); },
		},
		discardPending: async (_tend, slot) => { discardedPending.push(slot); },
		...(now === undefined ? {} : { now }),
	});
	const session = (id: string, displayName: string, unlisted = true): WorkerSession => ({ id, displayName, alive: true, ...(unlisted ? { unlisted: true as const } : {}) });
	return { drafts, tend, calls, discardedPending, session, entries: () => entries };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the first word locks a draft: renamed from the words, shown before it stops being a draft, and the other drafts let go", async () => {
	const w = world([draft("a", "sess-a"), draft("b", "sess-b")]);
	const ctx = { sessions: [w.session("sess-a", "worker:a · New worker"), w.session("sess-b", "worker:b · New worker")] };
	expect(await w.drafts.lock(w.tend, ctx, "sess-a", "  Fix the flaky login test\nand add a regression  ")).toBe(true);
	await settle();
	expect(w.calls.slice(0, 2)).toEqual([
		"rename sess-a worker:a · Fix the flaky login test | Fix the flaky login test\nand add a regression",
		"show sess-a",
	]);
	expect(w.calls).toContain("delete sess-b");
	expect(w.entries()).toEqual([{ ...draft("a", "sess-a"), provisional: undefined, goal: "Fix the flaky login test\nand add a regression" }].map(({ provisional: _, ...entry }) => entry));
});

test("a session that is no draft is not locked", async () => {
	const w = world([{ ...draft("a", "sess-a"), provisional: false }]);
	expect(await w.drafts.lock(w.tend, { sessions: [] }, "sess-a", "hello")).toBe(false);
	expect(w.calls).toEqual([]);
});

test("a discarded draft leaves nothing: its session archived then deleted, clone and all, or its pending launch disposed, and the entry gone", async () => {
	const w = world([draft("a", "sess-a"), draft("b")]);
	const ctx = { sessions: [w.session("sess-a", "worker:a · New worker")] };
	await w.drafts.discard(w.tend, ctx, "a");
	await w.drafts.discard(w.tend, ctx, "b");
	expect(w.calls).toEqual(["archive sess-a", "delete sess-a"]);
	expect(w.discardedPending).toEqual(["b"]);
	expect(w.entries()).toEqual([]);
});

test("discarding a Worker that is no longer a draft does nothing", async () => {
	const locked = { ...draft("a", "sess-a"), provisional: false };
	const w = world([locked]);
	await w.drafts.discard(w.tend, { sessions: [w.session("sess-a", "worker:a · Real work", false)] }, "a");
	expect(w.calls).toEqual([]);
	expect(w.entries()).toEqual([locked]);
});

test("the first reap of an activation lets every draft go; every reap lets go an unlisted session no draft owns", async () => {
	const w = world([draft("a", "sess-a")]);
	await w.drafts.reap(w.tend, { sessions: [w.session("sess-a", "worker:a · New worker")] });
	expect(w.calls).toEqual(["archive sess-a", "delete sess-a"]);
	expect(w.entries()).toEqual([]);

	const later = world([]);
	await later.drafts.reap(later.tend, { sessions: [] });
	(later.entries() as RosterEntry[]).push(draft("c", "sess-c"), draft("d"));
	await later.drafts.reap(later.tend, {
		sessions: [
			later.session("sess-c", "worker:c · New worker"),
			later.session("sess-d", "worker:d · New worker"),
			later.session("sess-orphan", "worker:gone · New worker"),
			later.session("sess-listed", "worker:e · Real work", false),
		],
	});
	expect(later.calls).toEqual(["archive sess-orphan", "delete sess-orphan"]);
});

test("words typed before the session stood become the draft's composer draft", async () => {
	const w = world([draft("a", "sess-a")]);
	await w.drafts.hold(w.tend, "sess-a", "half a thought");
	expect(w.calls).toEqual(["draft sess-a half a thought"]);
	await expect(w.drafts.hold(w.tend, "sess-z", "x")).rejects.toThrow(/no New worker draft/);
});

test("a draft left open past the hour is let go on a later pass; a younger one stays", async () => {
	const at = Date.parse("2026-09-30T12:00:00.000Z");
	let clock = at;
	const w = world([], () => clock);
	await w.drafts.reap(w.tend, { sessions: [] });
	(w.entries() as RosterEntry[]).push({ ...draft("old", "sess-old"), createdAt: "2026-09-30T12:00:00.000Z" }, { ...draft("young", "sess-young"), createdAt: "2026-09-30T12:50:00.000Z" });
	const ctx = { sessions: [w.session("sess-old", "worker:old · New worker"), w.session("sess-young", "worker:young · New worker")] };
	clock = at + 30 * 60 * 1000;
	await w.drafts.reap(w.tend, ctx);
	expect(w.calls).toEqual([]);
	clock = at + 61 * 60 * 1000;
	await w.drafts.reap(w.tend, ctx);
	expect(w.calls).toEqual(["archive sess-old", "delete sess-old"]);
	expect(w.entries().map((entry) => entry.slot)).toEqual(["young"]);
});
