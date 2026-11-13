import { expect, test } from "bun:test";

import { decisionNaming, savedDecisionsIn } from "./reviewer-decisions";
import { sourceWords, wordsSourceOf, wordsVerdict } from "./reviewer-requests";

const NOW = Date.parse("2026-11-11T23:40:00Z");
const DOMKM_ON_4102 = { id: "dec-0c93df69", text: "Brian, 11 Nov, in his session with the Lead:\n(1) \"waive CodeRabbit on #4106\": CodeRabbit's review is waived for #4106; Alan, domkm and both local reviewers still review.\n(2) #4102: silver-mole may request a review from domkm through the Fixers station's requestReview", expiresAt: "2026-11-12T23:30:00Z", savedAt: "2026-11-11T23:32:00Z", revokedAt: null };
const asking = (pr: number, logins: readonly string[], callsign = "silver-mole") => ({ pr, logins, callsign, now: NOW });

test("a saved decision of Brian's naming #4102 and domkm lets domkm be requested on #4102", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["@DomKM"]))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	expect(sourceWords({ kind: "decision", ids: ["dec-0c93df69"] })).toBe("Brian's saved decision dec-0c93df69");
	expect(sourceWords({ kind: "agent", callsign: "zesty-eagle" })).toBe("requested by zesty-eagle");
	expect(wordsSourceOf(wordsVerdict("Moss Tayberry", "request domkm: yes"))).toEqual({ kind: "words", callsign: "Moss Tayberry", quote: "request domkm: yes" });
});

test("a decision covers only the PR and reviewer it names together", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["alanpog"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["domkm", "alanpog"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(4106, ["domkm"]))).toBeNull();
	expect(decisionNaming([DOMKM_ON_4102], asking(410, ["domkm"]))).toBeNull();
});

test("an expired, revoked or unsaved decision covers nothing", () => {
	expect(decisionNaming([{ ...DOMKM_ON_4102, expiresAt: "2026-11-11T23:39:00Z" }], asking(4102, ["domkm"]))).toBeNull();
	expect(decisionNaming([{ ...DOMKM_ON_4102, revokedAt: "2026-11-11T23:35:00Z" }], asking(4102, ["domkm"]))).toBeNull();
	expect(decisionNaming([{ ...DOMKM_ON_4102, savedAt: null }], asking(4102, ["domkm"]))).toBeNull();
});

test("a decision that names a session covers only that session's request", () => {
	expect(decisionNaming([DOMKM_ON_4102], asking(4102, ["domkm"], "warm-toucan"))).toBeNull();
	const anyone = { ...DOMKM_ON_4102, text: "#4106: request reviews from alanpog and domkm." };
	expect(decisionNaming([anyone], asking(4106, ["alanpog", "domkm"], "warm-toucan"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
});

test("a decision that names a session by a one-word name covers only that session's request, whoever holds that session", () => {
	const forClover = { ...DOMKM_ON_4102, text: "#4102: clover may request a review from domkm." };
	expect(decisionNaming([forClover], asking(4102, ["domkm"], "clover"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	expect(decisionNaming([forClover], asking(4102, ["domkm"], "sorrel"))).toBeNull();
	const capital = { ...DOMKM_ON_4102, text: "#4102: Clover may request a review from domkm." };
	expect(decisionNaming([capital], asking(4102, ["domkm"], "sorrel"))).toBeNull();
	expect(decisionNaming([capital], asking(4102, ["domkm"], "Clover"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	const pair = { ...DOMKM_ON_4102, text: "#4102: Moss Tayberry may request a review from domkm." };
	expect(decisionNaming([pair], asking(4102, ["domkm"], "Moss Tayberry"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	expect(decisionNaming([pair], asking(4102, ["domkm"], "Sorrel"))).toBeNull();
	expect(decisionNaming([pair], asking(4102, ["domkm"], "Moss"))).toBeNull();
	expect(decisionNaming([pair], asking(4102, ["domkm"], "Tayberry"))).toBeNull();
	const half = { ...DOMKM_ON_4102, text: "#4102: Moss may request a review from domkm." };
	expect(decisionNaming([half], asking(4102, ["domkm"], "Moss Tayberry"))).toBeNull();
	const both = { ...DOMKM_ON_4102, text: "#4102: Moss Tayberry and Clover may request a review from domkm." };
	expect(decisionNaming([both], asking(4102, ["domkm"], "Clover"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	expect(decisionNaming([both], asking(4102, ["domkm"], "moss tayberry"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	const anyone = { ...DOMKM_ON_4102, text: "#4102: request a review from domkm." };
	expect(decisionNaming([anyone], asking(4102, ["domkm"], "sorrel"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
	const loginIsAName = { ...DOMKM_ON_4102, text: "#4102: request a review from clover." };
	expect(decisionNaming([loginIsAName], asking(4102, ["clover"], "sorrel"))).toEqual({ kind: "decision", ids: ["dec-0c93df69"] });
});

test("Safety's decisions answer is read as saved decisions, and an answer of another shape lists none", () => {
	const listed = { id: "dec-0c93df69", text: "#4102: request domkm", expiresAt: "2026-11-12T23:30:00Z", scope: "everyone", savedAt: "2026-11-11T23:32:00Z" };
	expect(savedDecisionsIn({ decisions: [listed, { id: 3 }] })).toEqual([{ id: "dec-0c93df69", text: "#4102: request domkm", expiresAt: "2026-11-12T23:30:00Z", savedAt: "2026-11-11T23:32:00Z", revokedAt: null }]);
	expect(savedDecisionsIn({ refused: "no" })).toEqual([]);
	expect(savedDecisionsIn(null)).toEqual([]);
});
