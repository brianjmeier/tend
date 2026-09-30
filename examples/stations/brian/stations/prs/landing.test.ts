/**
 * Land: Brian asks, from Day, for one PR of his — or a stack from its bottom
 * PR up — to be merged in order. PRs turns auto merge on for the bottom PR;
 * each PR above lands once the one below merged and its rebase onto main is
 * done. Nothing lands that Brian did not ask for. Phrased over the world
 * (`testing/world.ts`) and the running context (`testing/tend.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";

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

	test("once it merged, the land is done and its row gone", async () => {
		const tend = await standing({ prs: [mine(7), mine(8)] });
		await tend.press.land(7);
		await tend.tick();
		tend.github(7, { isMerged: true });
		await tend.tick();
		await expect(tend.press.stopLanding(7)).rejects.toThrow("No land stands on #7.");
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
		await expect(tend.press.stopLanding(2)).rejects.toThrow("No land stands on #2.");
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
	});

	test("auto merge someone turned off is not turned on again: the land holds and says so", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		tend.github(1, { isAutoMergeOn: false });
		await tend.tick();
		expect(armed(tend)).toHaveLength(1);
		expect(land(tend, 1)).toBe("Held · auto merge was turned off");
	});
});

describe("Stop landing", () => {
	test("withdraws the land: auto merge goes off where it was on, and nothing above is armed when the root merges", async () => {
		const tend = await standing({ prs: stack() });
		await tend.press.land(1, { stack: true });
		await tend.tick();
		await tend.press.stopLanding(2);
		expect(armed(tend)).toEqual([{ kind: "autoMerge", pr: 1, on: true }, { kind: "autoMerge", pr: 1, on: false }]);
		expect(land(tend, 1)).toBeNull();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.tick();
		expect(armed(tend)).toHaveLength(2);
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
