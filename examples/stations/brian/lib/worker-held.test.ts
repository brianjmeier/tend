import { expect, test } from "bun:test";

import { heldByChildren, type WorkerSummary } from "./worker-projection";

const REST = "2026-10-07T12:00:00.000Z";
const BEFORE = Date.parse(REST) - 60_000;
const AFTER = Date.parse(REST) + 60_000;

const child = (over: Partial<WorkerSummary>): WorkerSummary => ({
	slot: "child", sessionId: "sess-child", role: "background", origin: { kind: "session", sessionId: "sess-reviewer" },
	supervisor: "sess-reviewer", root: "reviewer", depth: 1, goal: "Check security", state: "running", tickets: [], ...over,
});
const heldAt = (lastActive: number | undefined, ...workers: WorkerSummary[]) => heldByChildren(workers, () => lastActive);

test("a working or still-launching child holds its supervisor, named by its session or, before it has one, its slot", () => {
	expect(heldAt(AFTER, child({ state: "running" }))).toEqual(new Map([["sess-reviewer", "sess-child"]]));
	expect(heldAt(AFTER, child({ state: "pending", sessionId: null }))).toEqual(new Map([["sess-reviewer", "child"]]));
});

test("a child that rested holds its supervisor until the supervisor moves after the rest", () => {
	const rested = child({ state: "returned", result: { status: "succeeded", at: REST, summary: "no findings" } });
	expect(heldAt(BEFORE, rested)).toEqual(new Map([["sess-reviewer", "sess-child"]]));
	expect(heldAt(AFTER, rested)).toEqual(new Map());
});

test("a rest not yet claimed still holds; a launch that failed holds until the supervisor moves after it", () => {
	expect(heldAt(AFTER, child({ state: "returned" }))).toEqual(new Map([["sess-reviewer", "sess-child"]]));
	const failed = child({ state: "failed", sessionId: null, failure: { at: REST, message: "no clone" } });
	expect(heldAt(BEFORE, failed)).toEqual(new Map([["sess-reviewer", "child"]]));
	expect(heldAt(AFTER, failed)).toEqual(new Map());
});

test("a frontline peer, an unsupervised child, or one archived or departed holds no one", () => {
	expect(heldAt(BEFORE, child({ role: "frontline" }), child({ supervisor: null }), child({ state: "archived" }), child({ state: "departed" }))).toEqual(new Map());
});
