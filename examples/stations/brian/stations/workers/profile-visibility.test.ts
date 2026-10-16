
import { MINUTE, testClock } from "tend/testing";
import { describe, expect, test } from "bun:test";

import { sessionKey } from "tend/kit";

import type { WorkerRegion } from "./station";
import type { WorkerSummary } from "./controller";
import { presentProfileWorkers, workerSearchRow } from "./profile-visibility";
import type { WorkerRow } from "./view-model-rows";

const at = testClock({ startsAt: Date.parse("2026-09-11T12:00:00Z") }).at;
const NOW = at(0);
const ago = (minutes: number) => new Date(at(-minutes * MINUTE)).toISOString();

const row = (over: Partial<Omit<WorkerRow, "sessionId">> = {}): WorkerRow & { sessionId: string } => ({
	slot: "s-1",
	sessionId: "w1",
	name: "Assess Bun 1.4.2 Upgrade Risks",
	life: "working",
	work: "working",
	lastActiveAt: null,
	promptedAt: null,
	word: "working",
	own: { work: "working", word: "working" },
	hand: "Reading the changelog for breaking changes in the test runner",
	ask: null,
	chips: [{ text: "tend" }, { text: "brian/the-4932", title: "brian/the-4932" }],
	branch: "feature/brian/the-4932",
	monitors: null,
	at: ago(14),
	machine: "local",
	ticket: null,
	project: null,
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

	test("the word is the row's own — settled · returned · needs you · 1 of 3 — the dot the row's, and a long hand line is clipped", () => {
		expect(workerSearchRow(row({ work: "needs", life: "needs", word: "needs you" }), NOW)).toMatchObject({ state: "needs", word: "needs you" });
		expect(workerSearchRow(row({ work: "done", life: "returned", word: "returned" }), NOW)).toMatchObject({ state: "returned", word: "returned" });
		expect(workerSearchRow(row({ work: "idle", life: "settled", word: "settled" }), NOW)).toMatchObject({ state: "settled", word: "settled" });
		expect(workerSearchRow(row({ work: "needs", life: "settled", word: "needs you · 1 of 3" }), NOW)).toMatchObject({ state: "needs", word: "needs you · 1 of 3" });
		const long = workerSearchRow(row({ hand: "x".repeat(100) }), NOW).subtitle ?? "";
		expect(long.length).toBe(72);
		expect(long.endsWith("…")).toBe(true);
	});

	test("⌘K finds a Worker by its ticket and its project", () => {
		expect(workerSearchRow(row({ ticket: "THE-4932", project: { id: "p-inbox", name: "Inbox" } }), NOW).keywords).toEqual(["tend", "brian/the-4932", "feature/brian/the-4932", "local", "THE-4932", "Inbox"]);
	});

	test("a row with no hand and no clock says neither", () => {
		const bare = workerSearchRow(row({ hand: null, at: null, chips: [], branch: null, machine: null }), NOW);
		expect(bare.subtitle).toBeUndefined();
		expect(bare.age).toBeUndefined();
		expect(bare.keywords).toEqual([]);
	});
});

describe("presentProfileWorkers", () => {
	const session = (id: string, displayName: string) => ({
		id,
		callsign: `called-${id}`,
		identityRevision: 0,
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
		summary: { live: 1, resting: 0, returned: 0, pending: 0, failed: 0, leaving: 0, departed: 0, archived: 0, migratedConversations: 0 },
		groups: [{ head: { kind: "frontline", sessionId: one.id, slot: "s-1", goal: one.displayName }, members: [{ slot: "s-1", sessionId: one.id, role: "frontline", depth: 0, status: "running", goal: one.displayName }] }],
		workers: [worker("s-1", one.id, one.displayName)],
		ungrouped: [],
		cleanupFailures: [],
		backlog: "backlog",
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

	describe("the sidebar", () => {
		const settled = (id: string, name: string) => ({ ...session(id, name), conversation: { ...one.conversation, status: "idle" as const } });
		const filedDraw = (sessions: { id: string; displayName: string }[], filed: WorkerRegion["filed"], projects: WorkerRegion["projects"]): WorkerRegion => ({
			...draw,
			groups: sessions.map((each) => ({ head: { kind: "frontline" as const, sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline" as const, depth: 0, status: "running" as const, goal: each.displayName }] })),
			workers: sessions.map((each) => worker(`s-${each.id}`, each.id, each.displayName)),
			...(filed === undefined ? {} : { filed }),
			...(projects === undefined ? {} : { projects }),
		});
		const inbox = { id: "p-inbox", name: "Inbox" };

		test("shows only what needs Brian or runs; an idle Worker stays reachable in ⌘K", () => {
			const runs = session("w-runs", "Upgrade Bun");
			const quiet = settled("w-quiet", "Old brief");
			const presented = presentProfileWorkers({ draw: filedDraw([runs, quiet], undefined, undefined), sessions: [runs, quiet], now: NOW });
			expect(presented.navigation?.rows.map((entry) => entry.id)).toEqual(["w-runs"]);
			expect(presented.search?.[0]?.rows.map((entry) => entry.id)).toEqual(["w-runs", "w-quiet"]);
		});

		test("two shown Workers of one project stand under a project row that opens Backlog's desk for the project; one alone stands bare", () => {
			const a = session("w-a", "Shared inbox lib");
			const b = session("w-b", "Workers adopt inbox");
			const c = session("w-c", "Namer prompt");
			const quiet = settled("w-quiet", "Inbox spike");
			const filed = { "s-w-a": { ticket: "THE-1", project: inbox }, "s-w-b": { ticket: "THE-2", project: inbox }, "s-w-quiet": { ticket: "THE-3", project: inbox }, "s-w-c": { ticket: "THE-4", project: { id: "p-namer", name: "Namer" } } };
			const presented = presentProfileWorkers({ draw: filedDraw([a, b, c, quiet], filed, [inbox, { id: "p-namer", name: "Namer" }]), sessions: [a, b, c, quiet], now: NOW });
			expect(presented.navigation?.rows.map((entry) => [entry.id, entry.title, entry.parent ?? null, entry.target] as const)).toEqual([
				["project:p-inbox", "Inbox", null, { station: "backlog", desk: "project:p-inbox" }],
				["w-a", "Shared inbox lib", "project:p-inbox", { desk: sessionKey("w-a") }],
				["w-b", "Workers adopt inbox", "project:p-inbox", { desk: sessionKey("w-b") }],
				["w-c", "Namer prompt", null, { desk: sessionKey("w-c") }],
			]);
		});

		test("a project row opens the project's desk on the Backlog station the draw names", () => {
			const a = session("w-a", "Shared inbox lib");
			const b = session("w-b", "Workers adopt inbox");
			const filed = { "s-w-a": { ticket: "THE-1", project: inbox }, "s-w-b": { ticket: "THE-2", project: inbox } };
			const presented = presentProfileWorkers({ draw: { ...filedDraw([a, b], filed, [inbox]), backlog: "backlog-2" }, sessions: [a, b], now: NOW });
			expect(presented.navigation?.rows[0]).toMatchObject({ id: "project:p-inbox", target: { station: "backlog-2", desk: "project:p-inbox" } });
		});

		test("before Workers' first draw the sidebar lists nothing: the draw names the projects its rows file under and Backlog's station their desks stand on", () => {
			expect(presentProfileWorkers({ draw: null, sessions: [one], now: NOW }).navigation?.rows).toEqual([]);
		});

		test("a running sub-Worker follows its Worker with no parent of its own, and the Worker wears the running dot; an idle one is left out", () => {
			const parent = settled("w-lead", "Ship the importer");
			const runs = session("w-runs", "Write the parser");
			const quiet = settled("w-sub-quiet", "Read the spec");
			const inside = [runs, quiet].map((each): WorkerSummary => ({ ...worker(`s-${each.id}`, each.id, each.displayName), role: "background", supervisor: parent.id, root: `s-${parent.id}`, depth: 1 }));
			const nested: WorkerRegion = {
				...draw,
				groups: [{ head: { kind: "frontline", sessionId: parent.id, slot: `s-${parent.id}`, goal: parent.displayName }, members: [{ slot: `s-${parent.id}`, sessionId: parent.id, role: "frontline", depth: 0, status: "running", goal: parent.displayName }, ...inside.map((each) => ({ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: 1, status: each.state, goal: each.goal }))] }],
				workers: [worker(`s-${parent.id}`, parent.id, parent.displayName), ...inside],
				filed: { [`s-${parent.id}`]: { ticket: "THE-1", project: inbox }, [`s-${runs.id}`]: { ticket: "THE-1", project: inbox } },
				projects: [inbox],
			};
			const presented = presentProfileWorkers({ draw: nested, sessions: [parent, runs, quiet], now: NOW });
			expect(presented.navigation?.rows.map((entry) => [entry.id, entry.state, entry.parent ?? null])).toEqual([["w-lead", "working", null], ["w-runs", "working", null]]);
		});
	});
});
