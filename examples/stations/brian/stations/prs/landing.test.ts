/**
 * Land: Brian asks, from Day, for one PR of his — or a stack from its bottom
 * PR up — to be merged in order. PRs turns auto merge on for the bottom PR;
 * each PR above lands once the one below merged and its rebase onto main is
 * done. A land ends by itself — Landed, or Held with the reason — and keeps
 * the PRs it merged listed as Merged until Brian clears it. Nothing lands
 * that Brian did not ask for. Phrased over the world
 * (`testing/world.ts`) and the running context (`testing/tend.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";

import { readLands } from "./landing";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type World, type WorldPull } from "./testing/world";

const PUSHED = "b".repeat(40);

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", isApproved: true, ...over });
const stack = (): WorldPull[] => [
	mine(1, { branch: "feature/base", base: "main" }),
	mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
];
const row = (tend: Tend, number: number) => {
	const found = tend.seen().find((candidate) => candidate.number === number);
	if (found === undefined) throw new Error(`#${number} is not on the page.`);
	return found;
};
const armed = (tend: Tend) => tend.happened.filter((event) => event.kind === "autoMerge");
const land = (tend: Tend, number: number) => {
	const row = tend.seen().find((candidate) => candidate.number === number);
	if (row === undefined) throw new Error(`#${number} is not on the page.`);
	return row.land;
};
/** GitHub merges the bottom PR and moves the one above onto main, as it does when the merged branch is deleted. */
const mergeBase = (tend: Tend) => {
	tend.github(1, { isMerged: true });
	tend.github(2, { base: "main" });
};

/** #1 merges under the land; #2 and #3, both stacked on it, are rebased onto main in the same pass — #2 green, #3 failing CI. */
const siblingsRebased = async (tend: Tend) => {
	await tend.tick();
	tend.github(1, { isMerged: true });
	tend.github(2, { base: "main" });
	tend.github(3, { base: "main" });
	await tend.tick();
	await tend.tick();
	const rebasers = tend.happened.filter((event) => event.kind === "started").map((event) => [event.pr, event.session] as const);
	expect(rebasers.map(([pr]) => pr)).toEqual([2, 3]);
	const sessionOf = (pr: number) => rebasers.find(([each]) => each === pr)![1];
	await tend.reports.fix(sessionOf(2), { pr: 2, verdict: "fixed", pushed: PUSHED });
	await tend.reports.fix(sessionOf(3), { pr: 3, verdict: "fixed", pushed: PUSHED });
	tend.github(2, { head: PUSHED });
	tend.github(3, { head: PUSHED, ci: "failing" });
	tend.worker(sessionOf(2), "resting");
	tend.worker(sessionOf(3), "resting");
	await tend.tick();
	await tend.tick();
};

describe("Land one pull request", () => {
	test("is recorded at once, and the next tick turns its auto merge on", async () => {
		const tend = await standing({ prs: [mine(7)] });
		expect(await tend.press.land(7)).toEqual([7]);
		expect(armed(tend)).toEqual([]);
		await tend.tick();
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 7, on: true }]);
		expect(land(tend, 7)).toBe("Landing");
	});

	test("waiting for an approval or CI is auto merge's to wait out, so it lands", async () => {
		const tend = await standing({ prs: [mine(7, { isApproved: false, ci: "running" })] });
		expect(await tend.press.land(7)).toEqual([7]);
	});

	test.each([
		["a draft", { isDraft: true }, "#7 cannot land: draft."],
		["failing CI", { ci: "failing" }, "#7 cannot land: CI · failing."],
		["a conflict", { hasConflicts: true }, "#7 cannot land: Rebase · conflict with main."],
		["changes asked", { changesRequestedBy: ["alice"] }, "#7 cannot land: Review · changes requested by @alice."],
		["someone else's", { author: "alice" }, "#7 cannot land: not yours."],
		["a release branch", { base: "release/1" }, "#7 merges into release/1, not main."],
	] satisfies [string, Partial<WorldPull>, string][])("is refused on %s, saying why, and nothing is armed", async (_name, over, why) => {
		const tend = await standing({ prs: [mine(7, over)] });
		await expect(tend.press.land(7)).rejects.toThrow(why);
		await tend.tick();
		expect(armed(tend)).toEqual([]);
		expect(land(tend, 7)).toBeNull();
	});

	test("a PR stacked on another is refused: its stack is landed from the bottom", async () => {
		const tend = await standing({ prs: stack() });
		await expect(tend.press.land(2)).rejects.toThrow("#2 is stacked on #1; land the stack from #1.");
	});

	test("asked again — by the same request, or another for the same PR — answers the land that stands and arms once", async () => {
		const tend = await standing({ prs: [mine(7)] });
		await tend.press.land(7, { id: "day-1" });
		await tend.tick();
		expect(await tend.press.land(7, { id: "day-1" })).toEqual([7]);
		expect(await tend.press.land(7, { id: "day-2" })).toEqual([7]);
		await tend.tick();
		expect(armed(tend)).toHaveLength(1);
	});

	test("once it merged, the land ends Landed by itself and keeps the PR listed as Merged until Brian clears it", async () => {
		const tend = await standing({ prs: [mine(7), mine(8)] });
		await tend.press.land(7);
		await tend.tick();
		tend.github(7, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(tend.lands()).toEqual([expect.objectContaining({ root: 7, prs: [7], state: "Landed", reason: "", endedAt: expect.any(Number) })]);
		expect(row(tend, 7)).toMatchObject({ plate: "landed", headline: "Merged", land: "Landed" });
		await expect(tend.press.cancelLand(7)).rejects.toThrow("The land on #7 already ended; Clear it instead.");
		await tend.press.clearLand(7);
		expect(tend.seen().map((each) => each.number)).toEqual([8]);
		expect(tend.lands()).toEqual([]);
	});

	test("GitHub refusing auto merge ends the land Held, saying why", async () => {
		const tend = await standing({ prs: [mine(7)] });
		await tend.press.land(7);
		tend.githubRefusesAutoMergeOnce("auto merge is not allowed for this repository");
		await tend.tick();
		expect(land(tend, 7)).toBe("Held · GitHub refused auto merge: auto merge is not allowed for this repository");
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#7 GitHub refused auto merge: auto merge is not allowed for this repository" })]);
		await tend.tick();
		expect(armed(tend)).toEqual([]);
	});

	test("a PR closed without merging ends the land Held", async () => {
		const tend = await standing({ prs: [mine(7)] });
		await tend.press.land(7);
		await tend.tick();
		tend.github(7, { isClosed: true });
		await tend.tick();
		await tend.tick();
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#7 closed without merging" })]);
	});

	test("Clear is refused while the land stands: it is cancelled first", async () => {
		const tend = await standing({ prs: [mine(7)] });
		await tend.press.land(7);
		await expect(tend.press.clearLand(7)).rejects.toThrow("The land on #7 still stands; Cancel land first.");
	});
});

describe("Land a stack", () => {
	test("lands bottom-up: the root first, the child once the root merged and its rebase onto main is done", async () => {
		const tend = await standing({ prs: stack() });
		expect(await tend.press.land(1, { stack: true })).toEqual([1, 2]);
		await tend.tick();
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }]);
		expect(land(tend, 1)).toBe("Landing · #2 next");
		expect(land(tend, 2)).toBe("Waiting · after #1");

		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		const rebase = tend.happened.find((event) => event.kind === "started");
		expect(rebase).toMatchObject({ pr: 2, goal: expect.stringContaining("rebase onto FETCH_HEAD") });
		expect(land(tend, 2)).toBe("Landing · Rebasing · onto main");
		expect(armed(tend)).toHaveLength(1);

		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		await tend.tick();
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 2, on: true }]);

		tend.github(2, { isMerged: true });
		await tend.tick();
		expect(tend.lands()).toEqual([expect.objectContaining({ root: 1, prs: [1, 2], state: "Landed" })]);
		expect(tend.seen().map((each) => [each.number, each.plate, each.land])).toEqual([[1, "landed", "Landed"], [2, "landed", "Merged"]]);
	});

	test("while it stands, a merged PR stays listed as Merged in the land's stack, and the land says the next one's words", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		expect(row(tend, 1)).toMatchObject({ plate: "landed", headline: "Merged", land: "Merged" });
		expect(tend.lands()).toEqual([{ root: 1, prs: [1, 2], state: "Landing", reason: "#2 Rebasing · onto main", endedAt: null }]);
	});

	test("a child that is not a draft is rebased onto main as well before its auto merge goes on", async () => {
		const tend = await standing({ prs: [mine(1, { branch: "feature/base", base: "main" }), mine(2, { branch: "feature/child", base: "feature/base" })] });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "started").map((event) => event.pr)).toEqual([2]);
		expect(land(tend, 2)).toBe("Landing · Rebasing · onto main");
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 2, on: true }]);
	});

	test("a PR it merged keeps publishing the lane sessions it had when last read open, across a restart", async () => {
		const tend = await standing({ prs: [mine(1, { branch: "feature/base", base: "main" }), mine(2, { branch: "feature/child", base: "feature/base" })] });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		tend.github(2, { isMerged: true });
		await tend.tick();
		await tend.reboot();
		const published = tend.published().items;
		expect(published.find((item) => item.number === 2)).toMatchObject({ isMerged: true, sessions: [{ lane: "fix", sessionId: "sess-1", isAlive: false }] });
		expect(published.find((item) => item.number === 1)).toMatchObject({ isMerged: true, sessions: [] });
	});

	test("a land file written before members kept their sessions still reads; a member's sessions of another shape do not", () => {
		const member = { pr: 1, parent: null, title: "Base", url: "https://github.com/acme/repo/pull/1" };
		const file = (members: unknown[]) => JSON.stringify({ version: 2, lands: [{ id: "land-1", root: 1, members, armed: [], rebasing: [], refused: [], merged: [], closed: [], at: 0, end: null }] });
		expect(readLands(file([member])).get(1)!.members).toEqual([member]);
		expect(() => readLands(file([{ ...member, sessions: "fix" }]))).toThrow();
	});

	test("a child that is not his is refused before anything lands", async () => {
		const tend = await standing({ prs: [mine(1, { branch: "feature/base" }), mine(2, { author: "alice", branch: "feature/child", base: "feature/base" })] });
		await expect(tend.press.land(1, { stack: true })).rejects.toThrow("#2 in the stack is not yours.");
	});

	test("survives a restart: the land stands where it was and goes on when the root merges", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		await tend.reboot();
		expect(land(tend, 1)).toBe("Landing · #2 next");
		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "started").map((event) => event.pr)).toEqual([2]);
	});

	test("a child still failing after its rebase is held with the gate's words, and not armed", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		mergeBase(tend);
		await tend.tick();
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED, ci: "failing" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(armed(tend)).toHaveLength(1);
		expect(land(tend, 2)).toBe("Held · CI · failing");
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#2 CI · failing" })]);
		tend.github(2, { ci: "green" });
		await tend.tick();
		await tend.tick();
		expect(armed(tend)).toHaveLength(1);
		expect(land(tend, 2)).toBe("Held · CI · failing");
	});

	test("a land that ends Held turns auto merge off on the PRs it armed that have not merged, and says so", async () => {
		const tend = await standing({ prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/left", base: "feature/base" }),
			mine(3, { branch: "feature/right", base: "feature/base" }),
		] });
		expect(await tend.press.land(1, { stack: true })).toEqual([1, 2, 3]);
		await siblingsRebased(tend);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 2, on: true }, { kind: "autoMerge", pr: 2, on: false }]);
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#3 CI · failing · auto merge turned off on #2" })]);
		expect(land(tend, 3)).toBe("Held · CI · failing · auto merge turned off on #2");
		await tend.tick();
		expect(armed(tend)).toHaveLength(3);
	});

	test("a land that ends Held leaves alone auto merge it did not turn on itself", async () => {
		const tend = await standing({ prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/left", base: "feature/base", isAutoMergeOn: true }),
			mine(3, { branch: "feature/right", base: "feature/base" }),
		] });
		await tend.press.land(1, { stack: true });
		await siblingsRebased(tend);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }]);
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#3 CI · failing" })]);
	});

	test("a land that ends Held says where turning its own auto merge off failed", async () => {
		const tend = await standing({ prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/left", base: "feature/base" }),
			mine(3, { branch: "feature/right", base: "feature/base" }),
		] });
		await tend.press.land(1, { stack: true });
		tend.githubRefusesAutoMergeOffOnce("auto merge is locked");
		await siblingsRebased(tend);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 2, on: true }]);
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#3 CI · failing · auto merge is still on for #2: auto merge is locked" })]);
	});

	test("auto merge someone turned off is not turned on again: the land holds and says so", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		tend.github(1, { isAutoMergeOn: false });
		await tend.tick();
		expect(armed(tend)).toHaveLength(1);
		expect(land(tend, 1)).toBe("Held · auto merge was turned off");
		expect(tend.lands()).toEqual([expect.objectContaining({ state: "Held", reason: "#1 auto merge was turned off" })]);
		await tend.press.clearLand(1);
		expect(land(tend, 1)).toBeNull();
	});
});

describe("Cancel land", () => {
	test("withdraws a land that merged nothing: auto merge goes off where it was on, the land is gone, and nothing above is armed when the root merges", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		await tend.press.cancelLand(2);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 1, on: false }]);
		expect(land(tend, 1)).toBeNull();
		expect(tend.lands()).toEqual([]);
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.tick();
		expect(armed(tend)).toHaveLength(2);
	});

	test("after a PR of it merged, ends the land Cancelled and keeps the merged PR listed until cleared", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		mergeBase(tend);
		await tend.tick();
		await tend.press.cancelLand(2);
		expect(tend.lands()).toEqual([expect.objectContaining({ root: 1, state: "Cancelled" })]);
		expect(row(tend, 1)).toMatchObject({ plate: "landed", land: "Merged" });
		expect(land(tend, 2)).toBeNull();
		await tend.press.clearLand(1);
		expect(tend.seen().map((each) => each.number)).toEqual([2]);
	});

	test("no land on the PR: nothing to cancel", async () => {
		const tend = await standing({ prs: [mine(7)] });
		await expect(tend.press.cancelLand(7)).rejects.toThrow("No land stands on #7.");
	});
});

describe("Without a land", () => {
	test("a promoted child is rebased and made ready under Fixing on, but its auto merge is never turned on", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: stack() });
		mergeBase(tend);
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toHaveLength(1);
		expect(armed(tend)).toEqual([]);
	});
});
