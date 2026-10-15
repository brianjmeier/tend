import { expect, test } from "bun:test";

import { createWorkerDrafts, type DraftTend } from "./worker-drafts";
import type { RosterEntry } from "./worker-roster";
import type { WorkerSession } from "./worker-tend";

const draft = (slot: string, sessionId?: string): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: "New worker", provisional: true,
	launch: { workspace: { mode: "conversation" }, interactive: true },
	...(sessionId === undefined ? {} : { sessionId }),
});

const world = (seed: RosterEntry[], heard: Record<string, string> = {}) => {
	let entries = seed;
	const calls: string[] = [];
	const discardedPending: string[] = [];
	const tend: DraftTend = {
		sessions: {
			delete: async (id) => { calls.push(`delete ${id}`); },
			rest: async (id) => { calls.push(`rest ${id}`); },
			revive: async (id) => { calls.push(`revive ${id}`); },
			show: async (id) => { calls.push(`show ${id}`); },
			rename: async (id, identity) => { calls.push(`rename ${id} ${identity.displayName} | ${identity.subtitle}`); },
			transcript: async ({ id }) => ({ items: heard[id] === undefined ? [] : [{ item: { role: "agent", parts: [{ kind: "text", text: "Ready." }] } }, { item: { role: "user", parts: [{ kind: "text", text: heard[id] }] } }] }),
		},
	};
	const drafts = createWorkerDrafts({
		roster: {
			entries: async () => entries,
			mutate: async (change) => { const next = change(entries); entries = next.entries; return next.result; },
			patch: async (slot, change) => { entries = entries.map((row) => (row.slot === slot ? change(row) : row)); },
		},
		discardPending: async (_tend, slot) => { discardedPending.push(slot); },
	});
	const session = (id: string, displayName: string, more: Partial<WorkerSession> = {}): WorkerSession => ({ id, displayName, alive: true, unlisted: true, ...more });
	return { drafts, tend, calls, discardedPending, session, entries: () => entries };
};

test("the first word locks a draft: renamed from the words, shown before it stops being a draft; other drafts stay", async () => {
	const w = world([draft("a", "sess-a"), draft("b", "sess-b")]);
	expect(await w.drafts.lock(w.tend, "sess-a", "  Fix the flaky login test\nand add a regression  ")).toBe(true);
	expect(w.calls).toEqual([
		"rename sess-a worker:a · Fix the flaky login test | Fix the flaky login test\nand add a regression",
		"show sess-a",
	]);
	expect(w.entries().map((entry) => [entry.slot, entry.provisional, entry.goal])).toEqual([
		["a", undefined, "Fix the flaky login test\nand add a regression"],
		["b", true, "New worker"],
	]);
	expect(await w.drafts.lock(w.tend, "sess-z", "hello")).toBe(false);
});

test("a draft stepped away from rests — program down, session and words kept; one already resting is left be", async () => {
	const w = world([draft("a", "sess-a"), draft("b", "sess-b")]);
	const ctx = { sessions: [w.session("sess-a", "worker:a · New worker"), w.session("sess-b", "worker:b · New worker", { alive: false })] };
	await w.drafts.rest(w.tend, ctx, "a");
	await w.drafts.rest(w.tend, ctx, "b");
	expect(w.calls).toEqual(["rest sess-a"]);
	expect(w.entries()).toHaveLength(2);
});

test("a draft back on screen stands again; a running one, or a Worker no longer a draft, is left be", async () => {
	const locked = { ...draft("c", "sess-c"), provisional: false };
	const w = world([draft("a", "sess-a"), draft("b", "sess-b"), locked]);
	const ctx = { sessions: [w.session("sess-a", "worker:a · New worker", { alive: false }), w.session("sess-b", "worker:b · New worker"), w.session("sess-c", "worker:c · Real work", { alive: false, unlisted: undefined })] };
	await w.drafts.revive(w.tend, ctx, "a");
	await w.drafts.revive(w.tend, ctx, "b");
	await w.drafts.revive(w.tend, ctx, "c");
	expect(w.calls).toEqual(["revive sess-a"]);
});

test("New worker reopens the newest standing draft and stands its program again; a draft whose session left is passed over", async () => {
	const w = world([draft("old", "sess-old"), draft("gone", "sess-gone"), draft("new", "sess-new")]);
	const ctx = { sessions: [w.session("sess-old", "worker:old · New worker"), w.session("sess-new", "worker:new · New worker", { alive: false })] };
	expect(await w.drafts.reopen(w.tend, ctx)).toEqual({ slot: "new", sessionId: "sess-new" });
	expect(w.calls).toEqual(["revive sess-new"]);
	expect(await world([draft("pending")]).drafts.reopen(w.tend, { sessions: [] })).toEqual({ slot: "pending" });
	expect(await world([]).drafts.reopen(w.tend, { sessions: [] })).toBeUndefined();
});

test("a discarded draft leaves nothing: its session deleted where it stands, clone and all, or its pending launch disposed, and the entry gone", async () => {
	const w = world([draft("a", "sess-a"), draft("b")]);
	const ctx = { sessions: [w.session("sess-a", "worker:a · New worker")] };
	await w.drafts.discard(w.tend, ctx, "a");
	await w.drafts.discard(w.tend, ctx, "b");
	expect(w.calls).toEqual(["delete sess-a"]);
	expect(w.discardedPending).toEqual(["b"]);
	expect(w.entries()).toEqual([]);
});

test("discarding a Worker that is no longer a draft does nothing", async () => {
	const locked = { ...draft("a", "sess-a"), provisional: false };
	const w = world([locked]);
	await w.drafts.discard(w.tend, { sessions: [w.session("sess-a", "worker:a · Real work", { unlisted: undefined })] }, "a");
	expect(w.calls).toEqual([]);
	expect(w.entries()).toEqual([locked]);
});

test("the reap keeps every draft and lets go only an unlisted session no draft owns", async () => {
	const w = world([draft("c", "sess-c"), draft("d")]);
	await w.drafts.reap(w.tend, {
		sessions: [
			w.session("sess-c", "worker:c · New worker", { alive: false }),
			w.session("sess-d", "worker:d · New worker"),
			w.session("sess-orphan", "worker:gone · New worker"),
			w.session("sess-listed", "worker:e · Real work", { unlisted: undefined }),
		],
	});
	expect(w.calls).toEqual(["delete sess-orphan"]);
	expect(w.entries()).toHaveLength(2);
});

test("a draft whose launch failed is never reopened and is let go by the reap; an archived draft is an archived Worker, kept for its Restore", async () => {
	const failed = { ...draft("failed"), launchFailure: { at: "2026-09-30T12:00:00.000Z", message: "origin unreachable" } };
	const archived = { ...draft("archived", "sess-archived"), archived: true };
	const w = world([draft("kept", "sess-kept"), failed, archived]);
	const ctx = { sessions: [w.session("sess-kept", "worker:kept · New worker")] };
	expect(await w.drafts.reopen(w.tend, ctx)).toEqual({ slot: "kept", sessionId: "sess-kept" });
	await w.drafts.reap(w.tend, ctx);
	expect(w.entries().map((entry) => entry.slot)).toEqual(["kept", "archived"]);
	expect(w.discardedPending).toEqual(["failed"]);
	expect(w.calls).toEqual([]);
	expect(await world([failed]).drafts.reopen(w.tend, { sessions: [] })).toBeUndefined();
});

test("a draft shown under the person's first words is a Worker before its entry stops being a draft: never reopened, rested or discarded", async () => {
	const w = world([draft("shown", "sess-shown"), draft("quiet", "sess-quiet")]);
	const ctx = { sessions: [w.session("sess-quiet", "worker:quiet · New worker"), w.session("sess-shown", "worker:shown · Fix the flaky login test", { unlisted: undefined })] };
	expect(await w.drafts.reopen(w.tend, ctx)).toEqual({ slot: "quiet", sessionId: "sess-quiet" });
	await w.drafts.rest(w.tend, ctx, "shown");
	await w.drafts.discard(w.tend, ctx, "shown");
	expect(w.calls).toEqual([]);
	expect(w.entries().map((entry) => entry.slot)).toEqual(["shown", "quiet"]);
});

test("a draft spoken to while no station heard it is passed over as a Worker, and the start's reconcile locks it under its first words once", async () => {
	const w = world([draft("spoken", "sess-spoken"), draft("quiet", "sess-quiet")], { "sess-spoken": "Fix the flaky login test" });
	const ctx = { sessions: [w.session("sess-quiet", "worker:quiet · New worker"), w.session("sess-spoken", "worker:spoken · New worker", { lastPromptAt: "2026-10-15T20:21:58.183Z" })] };
	expect(await w.drafts.reopen(w.tend, ctx)).toEqual({ slot: "quiet", sessionId: "sess-quiet" });
	await w.drafts.rest(w.tend, ctx, "spoken");
	await w.drafts.discard(w.tend, ctx, "spoken");
	expect(w.calls).toEqual([]);
	await w.drafts.lockSpoken(w.tend, ctx);
	await w.drafts.reap(w.tend, ctx);
	expect(w.calls).toEqual(["rename sess-spoken worker:spoken · Fix the flaky login test | Fix the flaky login test", "show sess-spoken"]);
	expect(w.entries().map((entry) => [entry.slot, entry.provisional, entry.goal])).toEqual([
		["spoken", undefined, "Fix the flaky login test"],
		["quiet", true, "New worker"],
	]);
});

test("two prompts heard at once lock the draft once, under the first words", async () => {
	const w = world([draft("a", "sess-a")]);
	expect(await Promise.all([w.drafts.lock(w.tend, "sess-a", "Fix the flaky test"), w.drafts.lock(w.tend, "sess-a", "and add a regression")])).toEqual([true, false]);
	expect(w.calls).toEqual(["rename sess-a worker:a · Fix the flaky test | Fix the flaky test", "show sess-a"]);
	expect(w.entries()[0]!.goal).toBe("Fix the flaky test");
});

test("a heard prompt whose lock fails tries again after a wait, and stops after its last try", async () => {
	const waits: number[] = [];
	const wait = async (ms: number) => { waits.push(ms); };
	const w = world([draft("a", "sess-a")]);
	let refusals = 1;
	const flaky: DraftTend = { sessions: { ...w.tend.sessions, rename: async (id, identity) => {
		if (refusals > 0) {
			refusals -= 1;
			throw new Error("the daemon is restarting");
		}
		return w.tend.sessions.rename(id, identity);
	} } };
	expect(await w.drafts.lockHeard(flaky, "sess-a", "Fix the flaky test", wait, new AbortController().signal)).toBe(true);
	expect(waits).toEqual([1_000]);
	expect(w.entries()[0]!.goal).toBe("Fix the flaky test");

	waits.length = 0;
	const down = world([draft("b", "sess-b")]);
	const refusing: DraftTend = { sessions: { ...down.tend.sessions, rename: async () => { throw new Error("gone"); } } };
	await expect(down.drafts.lockHeard(refusing, "sess-b", "Fix it", wait, new AbortController().signal)).rejects.toThrow("gone");
	expect(waits).toEqual([1_000, 4_000, 15_000]);
	expect(down.entries()[0]!.provisional).toBe(true);
});
