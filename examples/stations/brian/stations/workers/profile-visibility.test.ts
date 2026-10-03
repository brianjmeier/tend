/**
 * What the Workers station publishes to ⌘K (CK-03): a row per Worker that
 * says its work in Brian's words, its hand line and its age — where the
 * palette used to print "· Workers" and nothing else.
 */

import { describe, expect, test } from "bun:test";

import { sessionKey } from "tend/kit";

import type { WorkerRegion } from "./station";
import type { WorkerSummary } from "./controller";
import { presentProfileWorkers, workerSearchRow } from "./profile-visibility";
import type { WorkerRow } from "./view-model-rows";

const NOW = Date.parse("2026-09-11T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const row = (over: Partial<Omit<WorkerRow, "sessionId">> = {}): WorkerRow & { sessionId: string } => ({
	slot: "s-1",
	sessionId: "w1",
	name: "Assess Bun 1.4.2 Upgrade Risks",
	life: "working",
	work: "working",
	lastActiveAt: null,
	word: "working",
	own: { work: "working", word: "working" },
	hand: "Reading the changelog for breaking changes in the test runner",
	ask: null,
	chips: [{ text: "tend" }, { text: "brian/the-4932", title: "brian/the-4932" }],
	branch: "feature/brian/the-4932",
	cue: null,
	monitors: null,
	at: ago(14),
	machine: "local",
	children: [],
	...over,
});

describe("workerSearchRow", () => {
	test("the row says its work, its hand line and its age, and targets the Worker's desk", () => {
		expect(workerSearchRow(row(), NOW)).toEqual({
			id: "w1",
			sessionId: "w1",
			title: "Assess Bun 1.4.2 Upgrade Risks",
			state: "working",
			word: "working",
			subtitle: "Reading the changelog for breaking changes in the test runner",
			age: "14m",
			keywords: ["tend", "brian/the-4932", "feature/brian/the-4932", "local"],
			target: { desk: sessionKey("w1") },
		});
	});

	/* One source for the word (review 2 q5): ⌘K used to say "done" where the
	   page's row said "settled"; now it prints the row's own word, count and
	   all, and its dot is the row's — amber for a parent whose child asks. */
	test("the word is the row's own — settled · returned · needs you · 1 of 3 — the dot the row's, and a long hand line is clipped", () => {
		expect(workerSearchRow(row({ work: "needs", life: "needs", word: "needs you" }), NOW)).toMatchObject({ state: "needs", word: "needs you" });
		expect(workerSearchRow(row({ work: "done", life: "returned", word: "returned" }), NOW)).toMatchObject({ state: "returned", word: "returned" });
		expect(workerSearchRow(row({ work: "idle", life: "settled", word: "settled" }), NOW)).toMatchObject({ state: "settled", word: "settled" });
		expect(workerSearchRow(row({ work: "needs", life: "settled", word: "needs you · 1 of 3" }), NOW)).toMatchObject({ state: "needs", word: "needs you · 1 of 3" });
		const long = workerSearchRow(row({ hand: "x".repeat(100) }), NOW).subtitle ?? "";
		expect(long.length).toBe(72);
		expect(long.endsWith("…")).toBe(true);
	});

	test("a row with no hand and no clock says neither", () => {
		const bare = workerSearchRow(row({ hand: null, at: null, chips: [], branch: null, machine: null }), NOW);
		expect(bare.subtitle).toBeUndefined();
		expect(bare.age).toBeUndefined();
		expect(bare.keywords).toEqual([]);
	});
});

describe("presentProfileWorkers", () => {
	/* Fixtures and the presenter read the same injected instant. */
	const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
	const session = (id: string, displayName: string) => ({
		id,
		displayName,
		alive: true,
		machine: "local",
		terminal: "zellij",
		mail: { revision: 0, count: 0 },
		card: { station: null, agent: null },
		conversation: { program: "pi", status: "running" as const, revision: 1, epoch: 1, pendingRequests: 0 },
		createdAt: ago(14),
		lastActiveAt: ago(2),
	});
	const worker = (slot: string, sessionId: string, goal: string): WorkerSummary => ({
		slot, workerId: slot, sessionId, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, depth: 0, goal, state: "running", createdAt: ago(14),
		workspace: { mode: "isolated", cwd: `/clones/${slot}`, repository: "tend", branch: "feature/brian/the-1" },
	});
	const one = session("w1", "Assess Bun 1.4.2 Upgrade Risks");
	const draw: WorkerRegion = {
		summary: { live: 1, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
		groups: [{ head: { kind: "frontline", sessionId: one.id, slot: "s-1", goal: one.displayName }, members: [{ slot: "s-1", sessionId: one.id, role: "frontline", depth: 0, status: "running", goal: one.displayName }] }],
		workers: [worker("s-1", one.id, one.displayName)],
		ungrouped: [],
		cleanupFailures: [],
		files: {},
		reveal: {},
	};

	test("⌘K's rows are the sidebar's rows with their state, work word and age; both open the same desk", () => {
		const presented = presentProfileWorkers({ draw, sessions: [one], now: NOW });
		const [section] = presented.search ?? [];
		expect(section?.label).toBe("Workers");
		expect(section?.rows.map((entry) => [entry.id, entry.title, entry.target])).toEqual(presented.navigation?.rows.map((entry) => [entry.id, entry.title, entry.target]) ?? []);
		expect(section?.rows[0]).toMatchObject({ state: "working", word: "working", target: { desk: sessionKey("w1") } });
		expect(section?.rows[0]?.age).toMatch(/^\d+m$/);
		expect(section?.rows[0]?.keywords).toContain("feature/brian/the-1");
	});

	test("the subtitle names the configured local machine", () => {
		expect(presentProfileWorkers({ draw: { ...draw, machine: "local" }, sessions: [one], now: NOW }).subtitle).toBe("Work · Local · 1 worker");
		expect(presentProfileWorkers({ draw: { ...draw, machine: "dev-brian" }, sessions: [one], now: NOW }).subtitle).toBe("Work · dev-brian · 1 worker");
	});

	test("a parent whose background child asks is amber in the sidebar and ⌘K, and says the count the page's row says", () => {
		const parent = { ...one, conversation: { ...one.conversation, status: "idle" as const } };
		const child = { ...session("w2", "Check the deadline"), conversation: { program: "pi", status: "waiting" as const, revision: 1, epoch: 1, pendingRequests: 1, question: "Which deadline?" } };
		const inside: WorkerSummary = { ...worker("s-2", child.id, child.displayName), role: "background", supervisor: parent.id, root: "s-1", depth: 1 };
		const nested: WorkerRegion = {
			...draw,
			groups: [{ head: draw.groups[0]!.head, members: [draw.groups[0]!.members[0]!, { slot: "s-2", sessionId: child.id, role: "background", depth: 1, status: "running", goal: child.displayName }] }],
			workers: [...draw.workers, inside],
		};
		const presented = presentProfileWorkers({ draw: nested, sessions: [parent, child], now: NOW });
		expect(presented.navigation?.rows.map((entry) => [entry.id, entry.state])).toEqual([["w1", "needs"], ["w2", "needs"]]);
		expect(presented.search?.[0]?.rows.map((entry) => [entry.id, entry.state, entry.word])).toEqual([["w1", "needs", "needs you · 1 of 1"], ["w2", "needs", "needs you"]]);
	});
});
