import { expect, test } from "bun:test";

import { readReviewerAsks, reviewerAsks, reviewerAsksText, type ReviewerAsk } from "./reviewer-asks";

const noPeople = async () => [];

test("Brian's answers to reviewer questions survive a reload and still choose the reviewers", async () => {
	let text: string | null = null;
	const asker = { ask: async () => ({ id: "ask-1" }), answerOf: (): string | null => "Yes", withdraw: null };
	const first = reviewerAsks(readReviewerAsks(text), async (next: readonly ReviewerAsk[]) => { text = reviewerAsksText(next); }, () => {}, () => 0);
	await first.raise(asker, { repo: "acme/widgets", pr: 4060, logins: ["alanpog"], requester: { sessionId: "s-1", callsign: "tawny-stork" } });
	await first.take(asker, async () => {}, noPeople);
	const reloaded = reviewerAsks(readReviewerAsks(text), async () => {}, () => {}, () => 0);
	expect(reloaded.sourcesOf("acme/widgets", 4060)).toEqual([{ kind: "answer", answer: "Yes", logins: ["alanpog"] }]);
	expect(reloaded.sourcesOf("acme/other", 4060)).toEqual([]);
});

test("a reviewer asks file saved before questions covered several PRs still reads, as one-PR questions", () => {
	const saved = JSON.stringify({ version: 1, asks: [{ repo: "acme/widgets", pr: 4060, logins: ["alanpog"], ask: "ask-1", requesters: [], answer: "Yes", told: true }] });
	const reloaded = reviewerAsks(readReviewerAsks(saved), async () => {}, () => {}, () => 0);
	expect(reloaded.sourcesOf("acme/widgets", 4060)).toEqual([{ kind: "answer", answer: "Yes", logins: ["alanpog"] }]);
});

test("a batched asks file saved before answers named their PRs reads, and a Yes naming one PR counts only for it", () => {
	const ask = { repo: "acme/widgets", prs: [4107, 4101], logins: ["alanpog"], ask: "ask-1", raisedAt: 0, requesters: [], told: true };
	const saved = JSON.stringify({ version: 2, asks: [{ ...ask, answer: "Yes for #4107", chosen: ["alanpog"] }] });
	const reloaded = reviewerAsks(readReviewerAsks(saved), async () => {}, () => {}, () => 0);
	expect(reloaded.sourcesOf("acme/widgets", 4107)).toEqual([{ kind: "answer", answer: "Yes for #4107", logins: ["alanpog"] }]);
	expect(reloaded.sourcesOf("acme/widgets", 4101)).toEqual([]);
});

test("a reviewer asks file that is not this shape is refused rather than read as no answers", () => {
	expect(() => readReviewerAsks(JSON.stringify({ version: 1, asks: [{ pr: "4060" }] }))).toThrow("Invalid PR reviewer asks file.");
	expect(() => readReviewerAsks(JSON.stringify({ version: 2, asks: [{ prs: [4060] }] }))).toThrow("Invalid PR reviewer asks file.");
	expect(() => readReviewerAsks(JSON.stringify({ version: 3, asks: [{ prs: [4060] }] }))).toThrow("Invalid PR reviewer asks file.");
});
