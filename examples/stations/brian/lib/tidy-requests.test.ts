/**
 * The tidy request (rulings 9, 10 — 2026-09-30): Day's assistant sends
 * Workers a bounded list of proposals, each named once. Filing a Worker,
 * making a folder and renaming one are applied at once; a fresh session,
 * an archive and a clone's deletion wait on Brian's press. Only Day may ask;
 * Workers answers each proposal — applied, pending or refused with why.
 */

import { describe, expect, test } from "bun:test";

import { answerTidy, decodeTidied, decodeTidy, isConfirmed, PROPOSALS_AT_MOST, tidyOf, type Tidied, type Tidy, type TidyApplier, type TidyResult } from "./tidy-requests";

const POLICY = { asker: "day" };
const fromDay = { kind: "context", contextId: "day" } as const;
const FRESH = { id: "p1", kind: "fresh", workerId: "w1", reason: "Its conversation ran long." } as const;
const FILE = { id: "p2", kind: "file", workerId: "w2", folder: "Deep links", reason: "It builds the deep links." } as const;
const NEW_FOLDER = { id: "p3", kind: "newFolder", name: "Deep links", reason: "Three Workers build them." } as const;
const RENAME = { id: "p4", kind: "renameFolder", folder: "f-1", name: "Links", reason: "Shorter." } as const;
const applying = (answer: (tidy: Tidy) => TidyResult[] = (tidy) => tidy.proposals.map((proposal) => ({ id: proposal.id, state: isConfirmed(proposal) ? "pending" : "applied" }))) => {
	const asked: Tidy[] = [];
	const apply: TidyApplier = async (tidy) => {
		asked.push(tidy);
		return answer(tidy);
	};
	return { asked, apply };
};

describe("a tidy request", () => {
	test("from Day is applied in its order and answered per proposal, with how many wait on Brian", async () => {
		const { asked, apply } = applying();
		const input = { proposals: [NEW_FOLDER, FILE, RENAME, FRESH, { id: "p5", kind: "deleteClone", workerId: "w3", reason: "Archived last week." }] } as Tidy;
		expect(await answerTidy({ from: fromDay, input }, POLICY, apply)).toEqual({
			result: {
				results: [
					{ id: "p3", state: "applied" },
					{ id: "p2", state: "applied" },
					{ id: "p4", state: "applied" },
					{ id: "p1", state: "pending" },
					{ id: "p5", state: "pending" },
				],
				accepted: 2,
			},
		});
		expect(asked).toEqual([input]);
	});

	test("a proposal Workers would not take is refused on its own line, saying why, and the rest still stand", async () => {
		const { apply } = applying(() => [{ id: "p1", state: "refused", reason: "Brian dismissed it." }, { id: "p2", state: "applied" }]);
		expect(await answerTidy({ from: fromDay, input: { proposals: [FRESH, FILE] } }, POLICY, apply)).toEqual({
			result: { results: [{ id: "p1", state: "refused", reason: "Brian dismissed it." }, { id: "p2", state: "applied" }], accepted: 0 },
		});
	});

	test.each([
		["another context", { from: { kind: "context", contextId: "backlog" }, input: { proposals: [FRESH] } }, "Only day proposes a tidy."],
		["an agent", { from: { kind: "agent", sessionId: "s" }, input: { proposals: [FRESH] } }, "Only day proposes a tidy."],
		["no proposals", { from: fromDay, input: { proposals: [] } }, "names 1–50 proposals"],
		["the retired kind stop", { from: fromDay, input: { proposals: [{ ...FRESH, kind: "stop" }] } }, "names 1–50 proposals"],
		["one id twice", { from: fromDay, input: { proposals: [FRESH, { ...FILE, id: "p1" }] } }, "names 1–50 proposals"],
		["a reason on two lines", { from: fromDay, input: { proposals: [{ ...FRESH, reason: "one\ntwo" }] } }, "names 1–50 proposals"],
		["an extra key", { from: fromDay, input: { proposals: [{ ...FRESH, confirm: true }] } }, "names 1–50 proposals"],
		["a filing with no folder", { from: fromDay, input: { proposals: [{ id: "p2", kind: "file", workerId: "w2", reason: "r" }] } }, "names 1–50 proposals"],
		["a fresh naming a folder", { from: fromDay, input: { proposals: [{ ...FRESH, folder: "Deep links" }] } }, "names 1–50 proposals"],
		["a new folder with no name", { from: fromDay, input: { proposals: [{ id: "p3", kind: "newFolder", reason: "r" }] } }, "names 1–50 proposals"],
		["a rename naming a Worker", { from: fromDay, input: { proposals: [{ ...RENAME, workerId: "w1" }] } }, "names 1–50 proposals"],
		["too many", { from: fromDay, input: { proposals: Array.from({ length: PROPOSALS_AT_MOST + 1 }, (_, index) => ({ ...FRESH, id: `p${index}` })) } }, "names 1–50 proposals"],
	] as const)("from %s is refused whole, and nothing is applied", async (_name, request, why) => {
		const { asked, apply } = applying();
		const answer = await answerTidy(request, POLICY, apply);
		expect("refusal" in answer ? answer.refusal : "").toContain(why);
		expect(asked).toEqual([]);
	});

	test("Workers' own refusal of the whole request is the answer, in its words", async () => {
		const answer = await answerTidy({ from: fromDay, input: { proposals: [FRESH] } }, POLICY, async () => { throw new Error("The proposals will not read."); });
		expect(answer).toEqual({ refusal: "The proposals will not read." });
	});
});

describe("the shapes", () => {
	test("Day's encoder writes what Workers decodes, one line per reason, every kind's own keys", () => {
		const encoded = tidyOf([{ ...FRESH, reason: "  Its conversation\nran  long. " }, FILE, NEW_FOLDER, RENAME]);
		expect(encoded).toEqual({ proposals: [{ ...FRESH, reason: "Its conversation ran long." }, FILE, NEW_FOLDER, RENAME] });
		expect(decodeTidy(encoded)).toEqual(encoded);
	});

	test("the encoder refuses what Workers would refuse, saying the bound", () => {
		expect(() => tidyOf([])).toThrow("1–50 proposals");
		expect(() => tidyOf([{ ...FRESH, reason: "x".repeat(301) }])).toThrow("at most 300 characters");
	});

	test("a fresh session, an archive and a clone's deletion wait on Brian; filing and folders do not", () => {
		expect([FRESH, FILE, NEW_FOLDER, RENAME, { ...FRESH, kind: "archive" as const }, { ...FRESH, kind: "deleteClone" as const }].map(isConfirmed)).toEqual([true, false, false, false, true, true]);
	});

	test("the answer decodes as Day reads it; a refusal without its reason, or an unknown state, is not one", () => {
		const answer: Tidied = { results: [{ id: "p1", state: "pending" }, { id: "p2", state: "applied" }, { id: "p3", state: "refused", reason: "No such folder." }], accepted: 1 };
		expect(decodeTidied(answer)).toEqual(answer);
		expect(decodeTidied({ results: [{ id: "p1", state: "refused" }], accepted: 0 })).toBeNull();
		expect(decodeTidied({ results: [{ id: "p1", state: "done" }], accepted: 0 })).toBeNull();
		expect(decodeTidied({ accepted: 3 })).toBeNull();
	});
});
