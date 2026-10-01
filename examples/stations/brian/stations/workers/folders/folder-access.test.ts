import { describe, expect, test } from "bun:test";

import { delegatedBy, mayFile, mayShape, refuse, type FilingWorker } from "./folder-access";
import { handOf } from "../lib/caller";

/* A head with a child and a grandchild, and one Worker of nobody's. */
const WORKERS: readonly FilingWorker[] = [
	{ slot: "head", sessionId: "s-head", supervisor: null, goal: "Extract sprint grooming" },
	{ slot: "rank", sessionId: "s-rank", supervisor: "head", goal: "rank the boxes" },
	{ slot: "deep", sessionId: "s-deep", supervisor: "rank", goal: "the deep one" },
	{ slot: "other", sessionId: "s-other", supervisor: null, goal: "TEN-9 · loose end" },
];

const user = { kind: "user" } as const;
const agent = (sessionId: string) => ({ kind: "agent", sessionId }) as const;

describe("who may file a Worker", () => {
	test("the person files anyone", () => {
		expect(mayFile({ caller: user, slot: "other", workers: WORKERS }).ok).toBe(true);
	});

	test("a Worker files itself", () => {
		expect(mayFile({ caller: agent("s-rank"), slot: "rank", workers: WORKERS }).ok).toBe(true);
	});

	test("a Worker files what it delegated, to any depth", () => {
		expect(mayFile({ caller: agent("s-head"), slot: "rank", workers: WORKERS }).ok).toBe(true);
		expect(mayFile({ caller: agent("s-head"), slot: "deep", workers: WORKERS }).ok).toBe(true);
	});

	test("another Worker's is refused, in words that name the rule", () => {
		const verdict = mayFile({ caller: agent("s-rank"), slot: "other", workers: WORKERS });
		expect(verdict).toEqual({
			ok: false,
			because: "A Worker files itself and the Workers it delegated — TEN-9 · loose end is neither.",
		});
		expect(() => refuse(verdict)).toThrow("is neither");
	});

	test("a Worker files nothing upward — a child cannot file its parent", () => {
		expect(mayFile({ caller: agent("s-deep"), slot: "head", workers: WORKERS }).ok).toBe(false);
	});

	test("a session this station does not hold is refused before anything else", () => {
		expect(mayFile({ caller: agent("s-elsewhere"), slot: "rank", workers: WORKERS })).toEqual({
			ok: false,
			because: "Only a Worker of this station can file one.",
		});
	});

	test("a steward the station names files anyone", () => {
		const steward = (worker: FilingWorker) => worker.slot === "rank";
		expect(mayFile({ caller: agent("s-rank"), slot: "other", workers: WORKERS, steward }).ok).toBe(true);
		expect(mayFile({ caller: agent("s-head"), slot: "other", workers: WORKERS, steward }).ok).toBe(false);
	});

	test("the caller is the credential's — an agent cannot name another as itself", () => {
		/* Two Workers share nothing but the roster: the rule reads the session
		   id the wire stamped, and there is no input it could read instead. */
		expect(mayFile({ caller: agent("s-other"), slot: "rank", workers: WORKERS }).ok).toBe(false);
	});

	test("a cycle in the supervisor chain refuses rather than hangs", () => {
		const looped: FilingWorker[] = [
			{ slot: "a", sessionId: "s-a", supervisor: "b" },
			{ slot: "b", sessionId: "s-b", supervisor: "a" },
		];
		expect(delegatedBy(looped, "a", "ghost")).toBe(false);
		expect(mayFile({ caller: agent("s-a"), slot: "b", workers: looped }).ok).toBe(true);
		expect(mayFile({ caller: agent("s-a"), slot: "ghost", workers: looped }).ok).toBe(false);
	});
});

describe("who may change the shelf", () => {
	test("the person, and a steward", () => {
		expect(mayShape({ caller: user, workers: WORKERS }).ok).toBe(true);
		expect(mayShape({ caller: agent("s-rank"), workers: WORKERS }).ok).toBe(false);
		expect(mayShape({ caller: agent("s-rank"), workers: WORKERS, steward: (worker) => worker.slot === "rank" }).ok).toBe(true);
	});
});

const ownSessions = [{ id: "own-worker" }]
const shelfWorkers = [{ slot: "w-1", sessionId: "own-worker", supervisor: null }, { slot: "w-2", sessionId: "other", supervisor: null }]

test("Workers' folders: a granted agent files and shapes as the person would; the station's own Worker keeps its own rule", () => {
  expect(mayShape({ caller: handOf({ kind: "agent", sessionId: "day-assistant" }, ownSessions), workers: shelfWorkers })).toEqual({ ok: true })
  expect(mayFile({ caller: handOf({ kind: "agent", sessionId: "day-assistant" }, ownSessions), slot: "w-2", workers: shelfWorkers })).toEqual({ ok: true })
  expect(mayFile({ caller: handOf({ kind: "agent", sessionId: "own-worker" }, ownSessions), slot: "w-2", workers: shelfWorkers }).ok).toBe(false)
})
