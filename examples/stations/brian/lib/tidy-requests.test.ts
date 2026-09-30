/**
 * The tidy request: Day's assistant proposes stopping, archiving or deleting
 * the clone of named Workers; only Day may ask; the input is a bounded list
 * of proposals each named once; Workers' answer is how many stand on its
 * page, or its refusal in its own words.
 */

import { describe, expect, test } from "bun:test";

import { answerTidy, decodeTidied, decodeTidy, PROPOSALS_AT_MOST, tidyOf, type Tidy, type TidyRecorder } from "./tidy-requests";

const POLICY = { asker: "day" };
const fromDay = { kind: "context", contextId: "day" } as const;
const STOP = { id: "p1", kind: "stop", workerId: "w1", reason: "Its PR merged yesterday." } as const;
const recording = () => {
	const asked: Tidy[] = [];
	const record: TidyRecorder = async (tidy) => {
		asked.push(tidy);
		return tidy.proposals.length;
	};
	return { asked, record };
};

describe("a tidy request", () => {
	test("from Day is recorded and answered with how many stand", async () => {
		const { asked, record } = recording();
		const input = { proposals: [STOP, { id: "p2", kind: "deleteClone", workerId: "w2", reason: "Archived last week." }] } as Tidy;
		expect(await answerTidy({ from: fromDay, input }, POLICY, record)).toEqual({ result: { accepted: 2 } });
		expect(asked).toEqual([input]);
	});

	test.each([
		["another context", { from: { kind: "context", contextId: "backlog" }, input: { proposals: [STOP] } }, "Only day proposes a tidy."],
		["an agent", { from: { kind: "agent", sessionId: "s" }, input: { proposals: [STOP] } }, "Only day proposes a tidy."],
		["no proposals", { from: fromDay, input: { proposals: [] } }, "names 1–50 proposals"],
		["an unknown kind", { from: fromDay, input: { proposals: [{ ...STOP, kind: "kill" }] } }, "names 1–50 proposals"],
		["one id twice", { from: fromDay, input: { proposals: [STOP, { ...STOP, workerId: "w2" }] } }, "names 1–50 proposals"],
		["a reason on two lines", { from: fromDay, input: { proposals: [{ ...STOP, reason: "one\ntwo" }] } }, "names 1–50 proposals"],
		["an extra key", { from: fromDay, input: { proposals: [{ ...STOP, confirm: true }] } }, "names 1–50 proposals"],
		["too many", { from: fromDay, input: { proposals: Array.from({ length: PROPOSALS_AT_MOST + 1 }, (_, index) => ({ ...STOP, id: `p${index}` })) } }, "names 1–50 proposals"],
	] as const)("from %s is refused, and nothing is recorded", async (_name, request, why) => {
		const { asked, record } = recording();
		const answer = await answerTidy(request, POLICY, record);
		expect("refusal" in answer ? answer.refusal : "").toContain(why);
		expect(asked).toEqual([]);
	});

	test("the recorder's refusal is the answer, in its words", async () => {
		const answer = await answerTidy({ from: fromDay, input: { proposals: [STOP] } }, POLICY, async () => { throw new Error("The proposals will not read."); });
		expect(answer).toEqual({ refusal: "The proposals will not read." });
	});
});

describe("the shapes", () => {
	test("Day's encoder writes what Workers decodes, one line per reason", () => {
		const encoded = tidyOf([{ ...STOP, reason: "  Its PR\nmerged  yesterday. " }]);
		expect(encoded).toEqual({ proposals: [{ ...STOP, reason: "Its PR merged yesterday." }] });
		expect(decodeTidy(encoded)).toEqual(encoded);
	});

	test("the encoder refuses what Workers would refuse, saying the bound", () => {
		expect(() => tidyOf([])).toThrow("1–50 proposals");
		expect(() => tidyOf([{ ...STOP, reason: "x".repeat(301) }])).toThrow("at most 300 characters");
	});

	test("the answer decodes as Day reads it", () => {
		expect(decodeTidied({ accepted: 3 })).toEqual({ accepted: 3 });
		expect(decodeTidied({ accepted: -1 })).toBeNull();
		expect(decodeTidied({ accepted: "3" })).toBeNull();
	});
});
