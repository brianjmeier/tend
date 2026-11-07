import { expect, test } from "bun:test";

import { brianDeclinedReviewers } from "../reviewer-requests";
import { readReviewerAsks, reviewerAsks, reviewerAsksText, type ReviewerAsk } from "./reviewer-asks";

const noPeople = async () => [];

test("Brian's answers to reviewer questions survive a reload and still choose the reviewers", async () => {
	let text: string | null = null;
	const asker = { ask: async () => ({ id: "ask-1" }), answerOf: (): string | null => null, withdraw: null };
	const first = reviewerAsks(readReviewerAsks(text), async (next: readonly ReviewerAsk[]) => { text = reviewerAsksText(next); }, () => {}, () => 0);
	await first.raise(asker, { repo: "acme/widgets", pr: 4060, logins: ["alanpog"], requester: { sessionId: "s-1", callsign: "tawny-stork" } }, { tell: async () => {}, peopleOf: noPeople });
	asker.answerOf = () => "Yes";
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

const tawny = { sessionId: "s-1", callsign: "tawny-stork" };
const answeredLater = () => {
	const answers = new Map<string, string>();
	const told: { to: string; body: string }[] = [];
	const asker = { ask: async () => ({ id: "ask-1" }), answerOf: (ask: string): string | null => answers.get(ask) ?? null, withdraw: null };
	const reply = { tell: async (to: string, body: string) => { told.push({ to, body }); }, peopleOf: noPeople };
	const asks = reviewerAsks([], async () => {}, () => {}, () => 0);
	return { asks, asker, reply, answers, told };
};

test("a request after Brian answered Yes to Fixers' question goes through on the action, with no station pass between, and a later pass does not tell the session again", async () => {
	const { asks, asker, reply, answers, told } = answeredLater();
	const request = { repo: "acme/widgets", pr: 4355, logins: ["gupta-nakul"], requester: tawny };
	expect(typeof await asks.raise(asker, request, reply)).toBe("string");
	answers.set("ask-1", "Yes");
	expect(await asks.raise(asker, request, reply)).toEqual({ kind: "answer", answer: "Yes", logins: ["gupta-nakul"] });
	await asks.take(asker, reply.tell, noPeople);
	expect(told).toEqual([]);
});

test("a No read on the action refuses with Brian's words, and the pass does not tell it twice", async () => {
	const { asks, asker, reply, answers, told } = answeredLater();
	const request = { repo: "acme/widgets", pr: 4337, logins: ["kcharvi"], requester: tawny };
	await asks.raise(asker, request, reply);
	answers.set("ask-1", "No");
	expect(await asks.raise(asker, request, reply)).toBe(`Brian chooses reviewers. ${brianDeclinedReviewers(["kcharvi"], [4337], "No")}`);
	await asks.take(asker, reply.tell, noPeople);
	expect(told).toEqual([]);
});

test("another session that asked for the same reviewers is told Brian's answer when one session's request reads it", async () => {
	const { asks, asker, reply, answers, told } = answeredLater();
	const request = { repo: "acme/widgets", pr: 4355, logins: ["gupta-nakul"], requester: tawny };
	await asks.raise(asker, request, reply);
	await asks.raise(asker, { ...request, requester: { sessionId: "s-2", callsign: "quiet-jackal" } }, reply);
	answers.set("ask-1", "Yes");
	await asks.raise(asker, request, reply);
	await asks.take(asker, reply.tell, noPeople);
	expect(told.map((each) => each.to)).toEqual(["s-2"]);
});
