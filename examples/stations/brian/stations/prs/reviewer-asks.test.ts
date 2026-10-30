import { expect, test } from "bun:test";

import { readReviewerAsks, reviewerAsks, reviewerAsksText, type ReviewerAsk } from "./reviewer-asks";

test("Brian's answers to reviewer questions survive a reload and still choose the reviewers", async () => {
	let text: string | null = null;
	const asker = { ask: async () => ({ id: "ask-1" }), answerOf: (): string | null => "Yes" };
	const first = reviewerAsks(readReviewerAsks(text), async (next: readonly ReviewerAsk[]) => { text = reviewerAsksText(next); }, () => {});
	await first.raise(asker, { repo: "acme/widgets", pr: 4060, logins: ["alanpog"], requester: { sessionId: "s-1", callsign: "tawny-stork" } });
	await first.take(asker, async () => {});
	const reloaded = reviewerAsks(readReviewerAsks(text), async () => {}, () => {});
	expect(reloaded.sourcesOf("acme/widgets", 4060)).toEqual([{ kind: "answer", answer: "Yes", logins: ["alanpog"] }]);
	expect(reloaded.sourcesOf("acme/other", 4060)).toEqual([]);
});

test("a reviewer asks file that is not this shape is refused rather than read as no answers", () => {
	expect(() => readReviewerAsks(JSON.stringify({ version: 1, asks: [{ pr: "4060" }] }))).toThrow("Invalid PR reviewer asks file.");
});
