import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { REQUEST_ID_PATTERN } from "tend";

import { carryOnWords, couldNotWords, createSelfCompactions, type CompactingSession } from "./self-compaction";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const pathOf = (): string => {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), "tend-self-compaction-")));
	garbage.push(directory);
	return join(directory, "self-compactions.json");
};

const session = (id: string, status: string, extra: Partial<NonNullable<CompactingSession["conversation"]>> = {}): CompactingSession => ({
	id,
	conversation: { status, pendingRequests: 0, asks: { waiting: 0 }, ...extra },
});

const world = (path = pathOf(), activation = "activation-1") => {
	const configured: string[] = [];
	const sent: { id: string; body: string; requestId: string }[] = [];
	const reported: string[] = [];
	let refusal: string | null = null;
	let hold: { called: () => void; released: Promise<void> } | null = null;
	const compactions = createSelfCompactions({ path, activation, now: () => "2026-11-04T10:00:00.000Z", report: (line) => reported.push(line) });
	const io = {
		configure: async (id: string) => {
			configured.push(id);
			if (hold !== null) { hold.called(); await hold.released; }
			if (refusal !== null) throw new Error(refusal);
		},
		send: async (id: string, body: string, requestId: string) => { sent.push({ id, body, requestId }); },
	};
	return {
		path, compactions, io, configured, sent, reported,
		refuse: (words: string) => { refusal = words; },
		holdConfigure: () => {
			const called = Promise.withResolvers<void>();
			const released = Promise.withResolvers<void>();
			hold = { called: called.resolve, released: released.promise };
			return { called: called.promise, release: released.resolve };
		},
		pass: (sessions: readonly CompactingSession[]) => compactions.pass({ sessions, ...io }),
	};
};

test("a request on a resting Worker compacts it once and tells it to carry on with its note; a later pass does nothing more", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "THE-1 is committed; next is THE-2");
	await w.pass([session("sess-1", "idle")]);
	await w.pass([session("sess-1", "idle")]);
	expect(w.configured).toEqual(["sess-1"]);
	expect(w.sent).toHaveLength(1);
	expect(w.sent[0]!.body).toBe(carryOnWords("THE-1 is committed; next is THE-2"));
	expect(w.sent[0]!.requestId).toMatch(REQUEST_ID_PATTERN);
	expect(await w.compactions.pending()).toEqual([]);
});

test("nothing is compacted while the Worker runs, stops, or holds a question open", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "note");
	for (const busy of [session("sess-1", "running"), session("sess-1", "stopping"), session("sess-1", "compacting"), session("sess-1", "waiting"), session("sess-1", "idle", { pendingRequests: 1 }), session("sess-1", "idle", { asks: { waiting: 1 } })]) await w.pass([busy]);
	expect(w.configured).toEqual([]);
	await w.pass([session("sess-1", "idle")]);
	expect(w.configured).toEqual(["sess-1"]);
});

test("a Worker moved off its home account is compacted where it stands", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "note");
	await w.pass([session("sess-1", "idle", { movedFor: { program: "claude-code" } } as never)]);
	expect(w.configured).toEqual(["sess-1"]);
	expect(w.sent[0]!.body).toBe(carryOnWords("note"));
});

test("a second request before the first runs replaces the note, and one compaction runs", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "first");
	await w.compactions.ask("sess-1", "second");
	await w.pass([session("sess-1", "idle")]);
	expect(w.configured).toEqual(["sess-1"]);
	expect(w.sent.map((mail) => mail.body)).toEqual([carryOnWords("second")]);
});

test("a refused compaction tells the Worker why with its note, logs it, and clears the request", async () => {
	const w = world();
	w.refuse("Nothing to compact (session too small)");
	await w.compactions.ask("sess-1", "note");
	await w.pass([session("sess-1", "idle")]);
	expect(w.sent.map((mail) => mail.body)).toEqual([couldNotWords("Nothing to compact (session too small)", "note")]);
	expect(w.reported.join("\n")).toContain("Nothing to compact (session too small)");
	expect(await w.compactions.pending()).toEqual([]);
});

test("overlapping passes run a request once", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "note");
	const { called, release } = w.holdConfigure();
	const first = w.pass([session("sess-1", "idle")]);
	await called;
	await w.pass([session("sess-1", "idle")]);
	release();
	await first;
	expect(w.configured).toEqual(["sess-1"]);
	expect(w.sent).toHaveLength(1);
});

test("a request asked while its compaction runs is refused in plain words", async () => {
	const w = world();
	await w.compactions.ask("sess-1", "note");
	const { called, release } = w.holdConfigure();
	const first = w.pass([session("sess-1", "idle")]);
	await called;
	await expect(w.compactions.ask("sess-1", "again")).rejects.toThrow("Workers is compacting this conversation now");
	release();
	await first;
});

test("a request survives a reload and runs on the next activation", async () => {
	const before = world();
	await before.compactions.ask("sess-1", "note");
	const after = world(before.path, "activation-2");
	await after.pass([session("sess-1", "idle")]);
	expect(after.configured).toEqual(["sess-1"]);
	expect(after.sent.map((mail) => mail.body)).toEqual([carryOnWords("note")]);
});

test("a request whose Worker is gone is dropped without compacting anything", async () => {
	const w = world();
	await w.compactions.ask("sess-gone", "note");
	await w.pass([]);
	expect(w.configured).toEqual([]);
	expect(await w.compactions.pending()).toEqual([]);
});

test("a file holding a bare empty list reads as no requests: the ask is recorded and the Worker is compacted once it rests", async () => {
	const path = pathOf();
	writeFileSync(path, "[]");
	const w = world(path);
	await w.compactions.ask("sess-1", "THE-1 is committed");
	expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, asks: [{ sessionId: "sess-1", keep: "THE-1 is committed", askedAt: "2026-11-04T10:00:00.000Z", claimedBy: null, words: null }] });
	await w.pass([session("sess-1", "idle")]);
	expect(w.configured).toEqual(["sess-1"]);
	expect(w.sent[0]!.body).toBe(carryOnWords("THE-1 is committed"));
	expect(w.reported).toEqual([]);
});

for (const [name, contents] of [["another shape", '{"x":1}'], ["invalid JSON", "{not json"], ["a list with entries", '[{"sessionId":"sess-9"}]']] as const) {
	test(`a file holding ${name} is moved aside once, named in one trouble line, and the ask is recorded`, async () => {
		const path = pathOf();
		writeFileSync(path, contents);
		const w = world(path);
		await w.compactions.ask("sess-1", "note");
		await w.compactions.ask("sess-2", "other");
		const moved = join(dirname(path), "self-compactions.json.unreadable-20261104100000000");
		expect(readFileSync(moved, "utf8")).toBe(contents);
		expect(w.reported).toHaveLength(1);
		expect(w.reported[0]).toContain(moved);
		expect((await w.compactions.pending()).map((ask) => ask.sessionId)).toEqual(["sess-1", "sess-2"]);
		expect(readdirSync(dirname(path)).filter((entry) => entry.includes("unreadable"))).toEqual(["self-compactions.json.unreadable-20261104100000000"]);
	});
}

test("a file in Workers' own shape reads as it is and nothing is moved", async () => {
	const path = pathOf();
	writeFileSync(path, JSON.stringify({ version: 1, asks: [{ sessionId: "sess-1", keep: "note", askedAt: "2026-11-04T09:00:00.000Z", claimedBy: null, words: null }] }));
	const w = world(path);
	expect((await w.compactions.pending()).map((ask) => ask.keep)).toEqual(["note"]);
	expect(readdirSync(dirname(path)).some((entry) => entry.includes("unreadable"))).toBe(false);
	expect(existsSync(path)).toBe(true);
	expect(w.reported).toEqual([]);
});
