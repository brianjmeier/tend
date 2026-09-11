/**
 * What the Workers context publishes to ⌘K (CK-03): a row per Worker that
 * says its work in Brian's words, its hand line and its age — where the
 * palette used to print "· Workers" and nothing else.
 */

import { describe, expect, test } from "bun:test";

import { sessionKey } from "tend/kit";

import type { WorkerRegion } from "./context";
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
	word: "working",
	hand: "Reading the changelog for breaking changes in the test runner",
	chips: ["tend", "brian/the-4932"],
	branch: "feature/brian/the-4932",
	cue: null,
	monitors: [],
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

	test("the work word is the plate's, lowered — needs you · done · idle — and a long hand line is clipped", () => {
		expect(workerSearchRow(row({ work: "needs", life: "needs" }), NOW).word).toBe("needs you");
		expect(workerSearchRow(row({ work: "done", life: "returned" }), NOW).word).toBe("done");
		expect(workerSearchRow(row({ work: "idle", life: "settled" }), NOW).word).toBe("idle");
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
	/* The presenter reads the wall clock, so these ages do too. */
	const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
	const session = (id: string, displayName: string) => ({
		id,
		displayName,
		alive: true,
		machine: "local",
		terminal: "zellij",
		mail: { revision: 0, count: 0 },
		card: { context: null, agent: null },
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
		const presented = presentProfileWorkers({ draw, sessions: [one] }, { mode: "personal", personalRepository: "tend" });
		const [section] = presented.search ?? [];
		expect(section?.label).toBe("Workers");
		expect(section?.rows.map((entry) => [entry.id, entry.title, entry.target])).toEqual(presented.navigation?.rows.map((entry) => [entry.id, entry.title, entry.target]) ?? []);
		expect(section?.rows[0]).toMatchObject({ state: "working", word: "working", target: { desk: sessionKey("w1") } });
		expect(section?.rows[0]?.age).toMatch(/^\d+m$/);
		expect(section?.rows[0]?.keywords).toContain("feature/brian/the-1");
	});
});
