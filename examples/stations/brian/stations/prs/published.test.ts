/**
 * What PRs publishes for Day: every open PR in the words its row prints, its
 * place in its stack, whether it is Brian's, draft or armed, and the land's
 * words where one stands on it.
 */

import { describe, expect, test } from "bun:test";

import { prItemsOf } from "./published";
import { pullsOf, rowsOf } from "./testing/board";
import { ME, NOW, type World } from "./testing/world";

const READ = Date.parse(NOW);
const world: World = { now: NOW, prs: [
	{ number: 1, author: ME, ci: "green", isApproved: true, isAutoMergeOn: true, branch: "feature/base", headAgeMinutes: 30 },
	{ number: 2, author: ME, ci: "failing", branch: "feature/child", base: "feature/base", isDraft: true },
	{ number: 3, author: "alice", requestedReviewers: [ME] },
] };

const published = (landing: Record<number, string> = {}) => {
	const rows = rowsOf(world).map((row) => ({ ...row, land: landing[row.number] === undefined ? null : { root: 1, reason: landing[row.number]! } }));
	const listed = pullsOf(world).map((pr) => ({ ...pr, readAt: READ }));
	return prItemsOf(listed, rows, "acme/repo", READ);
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
});
