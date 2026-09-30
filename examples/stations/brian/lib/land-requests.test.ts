/**
 * The land request: Day, on Brian's press, asks PRs to land one pull request
 * or a stack from its root up. Only the one context whose press it carries
 * may ask; the input names exactly one target in PRs' repository; PRs'
 * answer is the land recorded, or its refusal in its own words.
 */

import { describe, expect, test } from "bun:test";

import { answerClearLand, answerLand, decodeClearedLand, decodeClearLand, decodeLand, decodeLanded, type Lander } from "./land-requests";

const POLICY = { asker: "day", repository: "acme/repo" };
const fromDay = { kind: "context", contextId: "day" } as const;
const recording = () => {
	const asked: Array<[string, number, boolean]> = [];
	const lander: Lander = async (id, number, isStack) => {
		asked.push([id, number, isStack]);
		return isStack ? [number, number + 1] : [number];
	};
	return { asked, lander };
};

describe("a land request", () => {
	test("for one PR is recorded under its request id and answered with the PR", async () => {
		const { asked, lander } = recording();
		expect(await answerLand({ id: "r1", from: fromDay, input: { pr: { repository: "acme/repo", number: 7 } } }, POLICY, lander)).toEqual({ result: { accepted: true, prs: [7] } });
		expect(asked).toEqual([["r1", 7, false]]);
	});

	test("for a stack is answered with every PR it lands, bottom first", async () => {
		const { asked, lander } = recording();
		expect(await answerLand({ id: "r2", from: fromDay, input: { stackRoot: { repository: "acme/repo", number: 11 } } }, POLICY, lander)).toEqual({ result: { accepted: true, prs: [11, 12] } });
		expect(asked).toEqual([["r2", 11, true]]);
	});

	test.each([
		["another context", { id: "r", from: { kind: "context", contextId: "backlog" }, input: { pr: { repository: "acme/repo", number: 7 } } }, "Only day asks for a land"],
		["an agent", { id: "r", from: { kind: "agent", sessionId: "s" }, input: { pr: { repository: "acme/repo", number: 7 } } }, "Only day asks for a land"],
		["both targets", { id: "r", from: fromDay, input: { pr: { repository: "acme/repo", number: 7 }, stackRoot: { repository: "acme/repo", number: 7 } } }, "names one pull request"],
		["no number", { id: "r", from: fromDay, input: { pr: { repository: "acme/repo" } } }, "names one pull request"],
		["another repository", { id: "r", from: fromDay, input: { pr: { repository: "acme/other", number: 7 } } }, "Only pull requests of acme/repo land here."],
	] as const)("from %s is refused, and nothing is recorded", async (_name, request, why) => {
		const { asked, lander } = recording();
		const answer = await answerLand(request, POLICY, lander);
		expect("refusal" in answer ? answer.refusal : "").toContain(why);
		expect(asked).toEqual([]);
	});

	test("the lander's refusal is the answer, in its words", async () => {
		const answer = await answerLand({ id: "r", from: fromDay, input: { pr: { repository: "acme/repo", number: 7 } } }, POLICY, async () => { throw new Error("#7 cannot land: draft."); });
		expect(answer).toEqual({ refusal: "#7 cannot land: draft." });
	});
});

describe("the shapes", () => {
	test("decode as the asker and PRs read them", () => {
		expect(decodeLand({ stackRoot: { repository: "acme/repo", number: 3 } })).toEqual({ stackRoot: { repository: "acme/repo", number: 3 } });
		expect(decodeLand({ pr: { repository: "acme/repo", number: 0 } })).toBeNull();
		expect(decodeLanded({ accepted: true, prs: [3, 4] })).toEqual({ accepted: true, prs: [3, 4] });
		expect(decodeLanded({ accepted: false, prs: [] })).toBeNull();
	});
});

describe("a clear-land request", () => {
	const clearing = () => {
		const cleared: number[] = [];
		return { cleared, clearer: async (number: number) => { cleared.push(number); } };
	};

	test("from Day clears the ended land on its root, as Brian's Clear does in PRs", async () => {
		const { cleared, clearer } = clearing();
		expect(await answerClearLand({ from: fromDay, input: { root: { repository: "acme/repo", number: 12 } } }, POLICY, clearer)).toEqual({ result: { cleared: true } });
		expect(cleared).toEqual([12]);
	});

	test.each([
		["another context", { from: { kind: "context", contextId: "backlog" }, input: { root: { repository: "acme/repo", number: 12 } } }, "Only day asks to clear a land"],
		["an agent", { from: { kind: "agent", sessionId: "s" }, input: { root: { repository: "acme/repo", number: 12 } } }, "Only day asks to clear a land"],
		["no root", { from: fromDay, input: { pr: { repository: "acme/repo", number: 12 } } }, "names the land's root"],
		["another repository", { from: fromDay, input: { root: { repository: "acme/other", number: 12 } } }, "Only lands of acme/repo clear here."],
	] as const)("from %s is refused, and nothing is cleared", async (_name, request, why) => {
		const { cleared, clearer } = clearing();
		const answer = await answerClearLand(request, POLICY, clearer);
		expect("refusal" in answer ? answer.refusal : "").toContain(why);
		expect(cleared).toEqual([]);
	});

	test("PRs' refusal is the answer, in its words", async () => {
		const answer = await answerClearLand({ from: fromDay, input: { root: { repository: "acme/repo", number: 12 } } }, POLICY, async () => { throw new Error("The land on #12 still stands; Cancel land first."); });
		expect(answer).toEqual({ refusal: "The land on #12 still stands; Cancel land first." });
	});

	test("its shapes decode as Day and PRs read them", () => {
		expect(decodeClearLand({ root: { repository: "acme/repo", number: 3 } })).toEqual({ root: { repository: "acme/repo", number: 3 } });
		expect(decodeClearLand({ root: { repository: "acme/repo", number: 3 }, extra: 1 })).toBeNull();
		expect(decodeClearedLand({ cleared: true })).toEqual({ cleared: true });
		expect(decodeClearedLand({ cleared: false })).toBeNull();
	});
});
