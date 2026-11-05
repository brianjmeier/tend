import { NOT_ASKED } from "./head-checks"
import { NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"
import { expect, test } from "bun:test";

import { factsOf, IN_HOURS, PULL_FIELDS, pullsQueryOf, replyOf } from "./facts";
import { headOf, type WorldPull } from "./testing/world";
import { EMPTY_MEMORY } from "./memory";
import { fingerprintOf } from "./store";
import { nodeOf } from "./testing/tend";

const labelled = (names: readonly string[], hasNextPage: boolean) => {
	const now = Date.parse("2026-09-25T12:00:00Z");
	const node = nodeOf({ number: 1 }, { prs: [{ number: 1 }] }, now, now - 60 * 60_000);
	return () => factsOf({ ...node, labels: { nodes: names.map((name) => ({ name })), pageInfo: { hasNextPage } } }, { me: "brian", reviewBot: "bot", now, reviewHours: IN_HOURS }, NOT_ASKED);
};
const otherLabels = Array.from({ length: 27 }, (_, index) => `other-${index}`);

test("only the adr label makes a PR an ADR PR, however many label pages it has", () => {
	expect(labelled(otherLabels, false)().isAdr).toBe(false);
	expect(labelled([...otherLabels.slice(0, 24), "adr", ...otherLabels.slice(24)], false)().isAdr).toBe(true);
});

test("an incomplete label page fails closed instead of guessing whether the PR is an ADR", () => {
	expect(labelled(otherLabels.slice(0, 20), true)).toThrow("PR #1 has an incomplete label window");
	expect(pullsQueryOf([1])).toContain("labels(first: 20) { pageInfo { hasNextPage endCursor }");
});

test("each pull in the batched query asks exactly the exported pull fields, so a stack read can ask the same", () => {
	expect(pullsQueryOf([7])).toContain(`pr7: pullRequest(number: 7) { ${PULL_FIELDS} }`);
});

test("native identities distinguish changes, thread replies and queue removals on the same head", () => {
	const world = { prs: [{ number: 3662, changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha" }], dequeuedReason: "checks failed" }] };
	const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
	const first = factsOf(node, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED);
	const later = factsOf({ ...node,
		reviewHistory: { ...node.reviewHistory, nodes: node.reviewHistory.nodes.map((review) => review.state === "CHANGES_REQUESTED" ? { ...review, id: "new-review" } : review) },
		reviewThreads: { ...node.reviewThreads, nodes: node.reviewThreads.nodes.map((thread) => ({ ...thread, latest: { ...thread.latest, nodes: thread.latest.nodes.map((comment) => ({ ...comment, id: "new-comment" })) } })) },
		queueEvents: { ...node.queueEvents, nodes: node.queueEvents.nodes.map((event) => ({ ...event, id: "new-removal" })) },
	}, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED);
	expect(first.changeRequestsAtHead[0]?.id).not.toBe(later.changeRequestsAtHead[0]?.id);
	expect(first.threads[0]?.id).toBe(later.threads[0]?.id);
	expect(first.threads[0]?.lastId).not.toBe(later.threads[0]?.lastId);
	expect(first.dequeued?.id).not.toBe(later.dequeued?.id);
	expect(first.head).toBe(headOf(3662));
});

test("an approval to read for follow-ups is another member's standing approval, at any head, with what it said: not a bot's, not an outsider's, not one overruled", () => {
	const number = 3668;
	const world = { prs: [{ number, author: "brian", recordedReviews: [
		{ id: "approval-older", head: "b".repeat(40), by: "reviewer-alpha", state: "APPROVED" as const, body: "Later, cover the retry edge." },
		{ id: "approval-bot", head: headOf(number), by: "coderabbitai", state: "APPROVED" as const, body: "LGTM", isBot: true },
		{ id: "approval-overruled", head: headOf(number), by: "reviewer-beta", state: "APPROVED" as const, body: "Fine." },
		{ id: "change-beta", head: headOf(number), by: "reviewer-beta", state: "CHANGES_REQUESTED" as const, body: "On second look, no." },
		{ id: "approval-outsider", head: headOf(number), by: "drive-by", state: "APPROVED" as const, body: "Also rewrite it in Rust.", isOutsider: true },
	] }] };
	const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
	const facts = factsOf(node, { me: "brian", reviewBot: "coderabbitai[bot]", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED);
	expect(facts.approvals).toEqual([{ id: "approval-older", by: "reviewer-alpha", body: "Later, cover the retry edge.", head: "b".repeat(40) }]);
});

test("a valid ask remains visible after a newer review submission and a second request remains distinct", () => {
	const world = { prs: [{ number: 3663, myReviewAt: headOf(3663), rereviewAsk: { at: Date.parse("2026-09-25T11:56:00Z") } }] };
	const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
	const ask = node.comments.nodes.find((comment) => comment.body.includes("@brian re-review"))!;
	const newerReview = { ...node, myReviews: { nodes: [{ ...node.myReviews.nodes[0]!, submittedAt: "2026-09-25T11:59:00Z" }] },
		reviewRequestEvents: { pageInfo: { hasPreviousPage: false }, nodes: [
			{ id: "ask-second", createdAt: "2026-09-25T11:57:00Z", requestedReviewer: { login: "brian" }, actor: { login: "reviewer-alpha" } },
		] },
	};
	const result = factsOf(newerReview, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED);
	expect(result.isRereviewAsked).toBe(false);
	expect(result.reviewAsks).toEqual([
		{ id: ask.id, createdAt: Date.parse(ask.createdAt), kind: "comment" },
		{ id: "ask-second", createdAt: Date.parse("2026-09-25T11:57:00Z"), kind: "requested" },
	]);
});

test("source freshness changes when the same head gains a new native ask or reply", () => {
  const world = { prs: [{ number: 3666, threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }], rereviewAsks: [{ id: "ask-1", at: Date.parse("2026-09-25T11:55:00Z") }] }] };
  const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
  const who = { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS };
  const first = factsOf(node, who, NOT_ASKED);
  const updated = factsOf({ ...node,
    comments: { ...node.comments, nodes: [...node.comments.nodes, { id: "ask-2", author: { __typename: "User", login: first.author }, body: "@brian re-review", createdAt: "2026-09-25T11:57:00Z" }] },
    reviewThreads: { ...node.reviewThreads, nodes: node.reviewThreads.nodes.map((thread) => ({ ...thread, latest: { nodes: [{ id: "comment-2", author: { __typename: "User", login: "reviewer-alpha" } }] } })) },
  }, who, NOT_ASKED);
  expect(fingerprintOf([{ gh: first, memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }])).not.toBe(fingerprintOf([{ gh: updated, memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }]));
});

test("an unidentifiable current review or unresolved thread fails the source read", () => {
  const world = { prs: [{ number: 3667, changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha" }] }] };
  const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
  const who = { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS };
  expect(() => factsOf({ ...node, reviewHistory: { ...node.reviewHistory, nodes: node.reviewHistory.nodes.map((review) => ({ ...review, id: "" })) } }, who, NOT_ASKED)).toThrow(/review identity/i);
  const commented = { id: "", author: { __typename: "User", login: "reviewer-beta" }, authorAssociation: "MEMBER", state: "COMMENTED" as const, body: "Why this?", submittedAt: null, commit: { oid: node.headRefOid } };
  expect(() => factsOf({ ...node, reviewHistory: { ...node.reviewHistory, nodes: [commented] } }, who, NOT_ASKED)).toThrow(/review identity/i);
  expect(() => factsOf({ ...node, reviewThreads: { ...node.reviewThreads, nodes: node.reviewThreads.nodes.map((thread) => ({ ...thread, latest: { nodes: [] } })) } }, who, NOT_ASKED)).toThrow(/thread identity/i);
});

test("an incomplete relevant identity window fails closed rather than forgetting observed asks", () => {
	const world = { prs: [{ number: 3664, rereviewAsk: { at: Date.parse("2026-09-25T11:56:00Z") } }] };
	const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
	expect(() => factsOf({ ...node, comments: { ...node.comments, pageInfo: { hasPreviousPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*comments/i);
	expect(() => factsOf({ ...node, reviewRequestEvents: { ...node.reviewRequestEvents, pageInfo: { hasPreviousPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*review request/i);
	expect(() => factsOf({ ...node, reviewRequests: { ...node.reviewRequests, pageInfo: { hasNextPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*review request/i);
	expect(() => factsOf({ ...node, latestReviews: { ...node.latestReviews, pageInfo: { hasNextPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*review identity/i);
	expect(() => factsOf({ ...node, reviewHistory: { ...node.reviewHistory, pageInfo: { hasPreviousPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*review history/i);
	expect(() => factsOf({ ...node, reviewThreads: { ...node.reviewThreads, pageInfo: { hasNextPage: true } } }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED)).toThrow(/incomplete.*thread/i);
});

test("the review bot's verdict at head is its latest review, and only when that review is on the head", () => {
	const number = 3670;
	const older = "b".repeat(40);
	const verdictOf = (recordedReviews: { id: string; head: string; by: string; state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED"; body: string; isBot?: boolean }[]) => {
		const world = { prs: [{ number, recordedReviews }] };
		const node = nodeOf(world.prs[0]!, world, Date.parse("2026-09-25T12:00:00Z"), Date.parse("2026-09-25T11:00:00Z"));
		return factsOf(node, { me: "brian", reviewBot: "coderabbitai[bot]", now: Date.parse("2026-09-25T12:00:00Z"), reviewHours: IN_HOURS }, NOT_ASKED).reviewBotVerdictAtHead;
	};
	const bot = (id: string, head: string, state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED") => ({ id, head, by: "coderabbitai", state, body: "", isBot: true });
	expect(verdictOf([bot("change-older", older, "CHANGES_REQUESTED"), bot("approve-head", headOf(number), "APPROVED")])).toBe("APPROVED");
	expect(verdictOf([bot("approve-older", older, "APPROVED")])).toBeNull();
	expect(verdictOf([bot("approve-head", headOf(number), "APPROVED"), bot("comment-head", headOf(number), "COMMENTED")])).toBe("COMMENTED");
	expect(verdictOf([{ id: "member", head: headOf(number), by: "reviewer-alpha", state: "APPROVED", body: "" }])).toBeNull();
});

test("the review bot's reply to my nudge at this head counts as asked, unless it failed or was rate limited", () => {
	const now = Date.parse("2026-09-25T12:00:00Z");
	const committedAt = now - 60 * 60_000;
	const who = { me: "brian", reviewBot: "coderabbitai[bot]", now, reviewHours: IN_HOURS };
	const factsWith = (words: string | null) => {
		const nudge = { id: "nudge", at: committedAt - 5 * 60_000, by: "brian", words: "@coderabbitai I pushed, please rereview" };
		const pr = { number: 3701, author: "brian", headAgeMinutes: 60, comments: words === null ? [nudge] : [nudge, { id: "bot", at: committedAt + 5 * 60_000, by: "coderabbitai", isBot: true, words }] };
		return factsOf(nodeOf(pr, { prs: [pr] }, now, committedAt), who, NOT_ASKED);
	};
	expect(factsWith("@brian Sure, I'll review the changes.")).toMatchObject({ hasNudgedThisHead: true, reviewBotNudge: { failures: 0, sinceLastFailureMs: null, isRateLimited: false, isResolved: false } });
	expect(factsWith("@brian I couldn't produce a complete response to this request. Please try again.")).toMatchObject({ hasNudgedThisHead: false, reviewBotNudge: { failures: 1, sinceLastFailureMs: 55 * 60_000, isRateLimited: false } });
	expect(factsWith("> ## ⚠️ Action not completed\n> Review rate limited.")).toMatchObject({ hasNudgedThisHead: false, reviewBotNudge: { failures: 0, isRateLimited: true } });
	expect(factsWith(null).hasNudgedThisHead).toBe(false);
});

test("CodeRabbit's replies are classified by their words", () => {
	expect(replyOf("@brian I couldn't produce a complete response to this request. Please try again.")).toBe("failed");
	expect(replyOf("⚠️ Action not completed … Review rate limited.")).toBe("rateLimited");
	expect(replyOf("✅ Action performed. Comments resolved and changes approved.")).toBe("answered");
});

test("CI is done and green apart from the review bot's own check, which only says whether it is running", () => {
	const now = Date.parse("2026-09-25T12:00:00Z");
	const who = { me: "brian", reviewBot: "coderabbitai[bot]", now, reviewHours: IN_HOURS };
	const factsAt = (over: Partial<WorldPull>) => {
		const pr = { number: 3702, author: "brian", ...over };
		return factsOf(nodeOf(pr, { prs: [pr] }, now, now - 60 * 60_000), who, NOT_ASKED);
	};
	expect(factsAt({ ci: "green", reviewBotCheck: "failed" })).toMatchObject({ isCiGreen: false, isCiDoneAndGreen: true, isReviewBotRunning: false });
	expect(factsAt({ ci: "green", reviewBotCheck: "pending" })).toMatchObject({ isCiDoneAndGreen: true, isReviewBotRunning: true });
	expect(factsAt({ ci: "running" })).toMatchObject({ isCiDoneAndGreen: false, isReviewBotRunning: false });
	expect(factsAt({ ci: "failing" })).toMatchObject({ isCiDoneAndGreen: false });
});

test("a check cancelled in favour of a later run that passed leaves CI green, whatever GitHub's own rollup says", () => {
	const now = Date.parse("2026-10-26T21:00:00Z");
	const who = { me: "brian", reviewBot: "coderabbitai[bot]", now, reviewHours: IN_HOURS };
	const pr = { number: 4112, author: "colleague" };
	const node = nodeOf(pr, { prs: [pr] }, now, now - 60 * 60_000);
	const gate = (conclusion: string, startedAt: string) => ({ __typename: "CheckRun" as const, name: "ADR Approval Gate", status: "COMPLETED", conclusion, startedAt });
	const factsWith = (nodes: ReturnType<typeof gate>[]) => factsOf({ ...node, commits: { nodes: node.commits.nodes.map(({ commit }) => ({ commit: { ...commit, statusCheckRollup: { state: "FAILURE" as const, checks: { pageInfo: { hasNextPage: false }, nodes } } } })) } }, who, NOT_ASKED);
	expect(factsWith([gate("CANCELLED", "2026-10-26T20:16:59Z"), gate("SUCCESS", "2026-10-26T20:17:12Z")])).toMatchObject({ isCiFailing: false, isCiGreen: true, isCiDoneAndGreen: true });
	expect(factsWith([gate("SUCCESS", "2026-10-26T20:16:59Z"), gate("CANCELLED", "2026-10-26T20:17:12Z")])).toMatchObject({ isCiFailing: true, isCiGreen: false, isCiDoneAndGreen: false });
});
