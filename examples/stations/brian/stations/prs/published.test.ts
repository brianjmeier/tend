/**
 * What PRs publishes for Day: every open PR in the words its row prints, its
 * place in its stack, whether it is Brian's, draft or armed, and the land's
 * words where one holds it; each PR a kept land merged, in the land's stack;
 * and the lands themselves.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { mergedRowOf } from "./landing";
import type { PrLand } from "./lib/pr-items";
import { prItemsOf } from "./published";
import { pullsOf, rowsOf } from "./testing/board";
import { tendOf, type Tend } from "./testing/tend";
import { ME, NOW, type World } from "./testing/world";

const READ = Date.parse(NOW);
const world: World = { now: NOW, prs: [
	{ number: 1, author: ME, ci: "green", isApproved: true, isAutoMergeOn: true, branch: "feature/base", headAgeMinutes: 30 },
	{ number: 2, author: ME, ci: "failing", branch: "feature/child", base: "feature/base", isDraft: true },
	{ number: 3, author: "alice", requestedReviewers: [ME] },
] };

const published = (landing: Record<number, string> = {}, lands: PrLand[] = []) => {
	const rows = rowsOf(world).map((row) => ({ ...row, land: landing[row.number] === undefined ? null : { root: 1, reason: landing[row.number]!, isMerged: false, hasEnded: false } }));
	const listed = pullsOf(world).map((pr) => ({ ...pr, readAt: READ }));
	return prItemsOf(listed, rows, "acme/repo", READ, lands);
};
const itemOf = (number: number, landing: Record<number, string> = {}) => published(landing).items.find((item) => item.number === number)!;

describe("published pull requests", () => {
	test("say each PR in its row's words, the gate's name first where the row prints one", () => {
		expect(itemOf(1).reason).toBe("Merge · auto merge on");
		expect(itemOf(3).reason).toBe("Review · asked you");
		expect(published().publishedAt).toBe(READ);
	});

	test("place each PR in its stack: the root at 0, a child on its parent", () => {
		expect(itemOf(1).stack).toEqual({ root: 1, position: 0, parent: null });
		expect(itemOf(2).stack).toEqual({ root: 1, position: 1, parent: 1 });
	});

	test("carry his, draft and auto merge, and when the head was pushed", () => {
		expect(itemOf(1)).toMatchObject({ isMine: true, isDraft: false, isAutoMergeOn: true, updatedAt: READ - 30 * 60_000, url: "https://github.com/acme/repo/pull/1" });
		expect(itemOf(2)).toMatchObject({ isMine: true, isDraft: true, isAutoMergeOn: false });
		expect(itemOf(3)).toMatchObject({ isMine: false });
	});

	test("carry the land's words where one stands, none elsewhere", () => {
		expect(itemOf(1, { 1: "Landing · #2 next" }).landing).toBe("Landing · #2 next");
		expect(itemOf(3, { 1: "Landing · #2 next" }).landing).toBeNull();
	});

	test("carry the lane sessions PRs holds on each open PR, the running one first, then the most lately active", () => {
		const session = (id: string, running: boolean, lastActiveAt: number) => ({ id, running, checkout: "/tmp/c", startedAt: 0, lastActiveAt });
		const rows = rowsOf(world);
		const listed = pullsOf(world).map((pr) => pr.gh.number !== 1 ? { ...pr, readAt: READ } : {
			...pr, readAt: READ, memory: { ...pr.memory, sessions: { "self-review": session("s-review", false, 5), fix: session("s-fix", true, 1), nudge: session("s-nudge", false, 9) } },
		});
		const items = prItemsOf(listed, rows, "acme/repo", READ, []).items;
		expect(items.find((item) => item.number === 1)!.sessions).toEqual([
			{ lane: "fix", sessionId: "s-fix", isAlive: true }, { lane: "nudge", sessionId: "s-nudge", isAlive: false }, { lane: "self-review", sessionId: "s-review", isAlive: false },
		]);
		expect(items.find((item) => item.number === 3)!.sessions).toEqual([]);
	});

	test("leave out a session the daemon has not named yet", () => {
		const listed = pullsOf(world).map((pr) => ({ ...pr, readAt: READ, memory: { ...pr.memory, sessions: { fix: { id: "", handle: "h-1", running: true, checkout: "/tmp/c", startedAt: 0, lastActiveAt: 0 } } } }));
		expect(prItemsOf(listed, rowsOf(world), "acme/repo", READ, []).items[0]!.sessions).toEqual([]);
	});

	test("list a PR a kept land merged as Merged, in the land's stack, beside the land itself", () => {
		const land: PrLand = { root: 9, prs: [9, 1], state: "Landing", reason: "#1 Merging · auto merge on", endedAt: null };
		const rows = [...rowsOf(world), mergedRowOf({ pr: 9, parent: null, title: "Base the ledger", url: "https://github.com/acme/repo/pull/9" }, ME, { root: 9, reason: "Merged", isMerged: true, hasEnded: false })];
		const items = prItemsOf(pullsOf(world).map((pr) => ({ ...pr, readAt: READ })), rows, "acme/repo", READ, [land]);
		expect(items.items.find((item) => item.number === 9)).toMatchObject({ reason: "Merged", landing: "Merged", isMerged: true, isAutoMergeOn: false, stack: { root: 9, position: 0, parent: null }, updatedAt: READ });
		expect(items.items.find((item) => item.number === 1)).toMatchObject({ isMerged: false, stack: { root: 9, position: 1, parent: 9 } });
		expect("sessions" in items.items.find((item) => item.number === 9)!).toBe(false);
		const kept = prItemsOf(pullsOf(world).map((pr) => ({ ...pr, readAt: READ })), rows, "acme/repo", READ, [land], new Map([[9, [{ lane: "fix", sessionId: "s-9", isAlive: false }]]]));
		expect(kept.items.find((item) => item.number === 9)!.sessions).toEqual([{ lane: "fix", sessionId: "s-9", isAlive: false }]);
		expect(items.lands).toEqual([land]);
	});
});

const HOUR_MS = 60 * 60_000;
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (given: World): Promise<Tend> => {
	const tend = await tendOf(given);
	stands.push(tend);
	return tend;
};

describe("published pull requests closed without merging (answer 12)", () => {
	test("a PR closed lately is published Closed, standing alone, stamped when it closed; one closed over a week ago, or merged, is not; an open one says it is not closed", async () => {
		const tend = await standing({ now: NOW, prs: [
			{ number: 1, author: ME, ci: "green" },
			{ number: 2, author: ME, title: "Try the old ledger", isClosed: true, closedHoursAgo: 30 },
			{ number: 3, author: "alice", isClosed: true, closedHoursAgo: 8 * 24 },
			{ number: 4, author: ME, isMerged: true },
		] });
		await tend.tick();
		const { items, publishedAt } = tend.published();
		expect(items.map((item) => item.number)).toEqual([1, 2]);
		expect(items[0]).toMatchObject({ isClosed: false, isMerged: false });
		expect(items[1]).toEqual({
			number: 2, repository: "acme/repo", title: "Try the old ledger", url: "https://github.com/acme/repo/pull/2", reason: "Closed",
			stack: { root: 2, position: 0, parent: null }, isDraft: false, isMerged: false, isClosed: true, isAutoMergeOn: false, isMine: true,
			landing: null, updatedAt: publishedAt - 30 * HOUR_MS, sessions: [],
		});
	});

	test("Close closes his PR on GitHub without merging, and from the next read it is published Closed; another's PR is refused", async () => {
		const tend = await standing({ now: NOW, prs: [{ number: 1, author: ME, ci: "green" }, { number: 2, author: "alice" }] });
		await tend.tick();
		await tend.press.close(1);
		expect(tend.happened.filter((event) => event.kind === "closed")).toEqual([{ kind: "closed", pr: 1 }]);
		await tend.tick();
		expect(tend.published().items.find((item) => item.number === 1)).toMatchObject({ reason: "Closed", isClosed: true, isMerged: false });
		expect(tend.seen().map((row) => row.number)).toEqual([2]);
		await expect(tend.press.close(2)).rejects.toThrow("Only your pull requests are closed here.");
		expect(tend.happened.filter((event) => event.kind === "closed")).toHaveLength(1);
	});
});
