import { afterEach, expect, test } from "bun:test";

import { sourceNaming } from "../reviewer-requests";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", reviewBot: "reviewedHead", ...over });
const requested = (tend: Tend) => tend.happened.filter((event) => event.kind === "reviewRequested");

test("setting the rule requests its reviewer on every ready, green PR of Brian's on the same pass; it stands across a restart, and once cleared nothing more is requested", async () => {
	const tend = await tendOf({ prs: [mine(1), mine(2, { isDraft: true }), mine(3, { ci: "failing" }), mine(4, { requestedReviewers: ["alice"] })] });
	stands.push(tend);
	await tend.climb();
	expect(requested(tend)).toEqual([]);
	await tend.reviewers.set(["tarun"]);
	await tend.climb();
	expect(requested(tend)).toEqual([{ kind: "reviewRequested", pr: 1, reviewers: ["tarun"] }]);
	expect(tend.draw().reviewerRule).toMatchObject({ logins: ["tarun"], project: null, setBy: "brian" });
	await tend.reboot();
	expect(tend.draw().reviewerRule).toMatchObject({ logins: ["tarun"] });
	await tend.reviewers.clear();
	expect(tend.draw().reviewerRule).toBeNull();
	await tend.climb();
	expect(requested(tend)).toHaveLength(1);
});

test("a rule naming a project Backlog does not know, or a login GitHub could not have, is refused and nothing changes", async () => {
	const tend = await tendOf({ prs: [mine(1)] });
	stands.push(tend);
	await expect(tend.reviewers.set(["tarun"], "nope")).rejects.toThrow("No Linear project “nope”");
	await expect(tend.reviewers.set(["-bad-"])).rejects.toThrow("is not a GitHub login");
	expect(tend.draw().reviewerRule).toBeNull();
});

const asking = (answer: string | null) => ({ ask: async () => ({ id: "ask-2" }), answerOf: (id: string) => (id === "ask-1" ? answer : null), isOpen: (id: string) => id === "ask-1", withdraw: null, raised: () => [] });
const standingAsk = (tend: Tend, pr: number) => {
	const head = tend.store().listed().find((each) => each.gh.number === pr)!.gh.head;
	tend.writeLadder({ [pr]: { head, quietSince: null, stalledSince: null, tried: [], parkedUntil: null, asked: { id: "ask-1", head, at: 0, why: "no reviewer asked", answer: null, replaces: [] } } });
};

test("Brian's answer “Request review from bob” requests bob, and bob alone stays his to name on that PR across a restart", async () => {
	const tend = await tendOf({ prs: [mine(1, { isDraft: true }), mine(2, { isDraft: true })] });
	stands.push(tend);
	standingAsk(tend, 1);
	await tend.reboot();
	await tend.climb(asking("Request review from bob"));
	expect(requested(tend)).toEqual([{ kind: "reviewRequested", pr: 1, reviewers: ["bob"] }]);
	const answered = { kind: "answer", answer: "Request review from bob", logins: ["bob"] } as const;
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["bob"])).toEqual(answered);
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["alice"])).toBeNull();
	expect(sourceNaming(tend.reviewers.sourcesOf(2), ["bob"])).toBeNull();
	await tend.reboot();
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["bob"])).toEqual(answered);
});

test("Brian's reviewer rule naming tarun is the source of its own request, and of nobody else's", async () => {
	const tend = await tendOf({ prs: [mine(1)] });
	stands.push(tend);
	await tend.reviewers.set(["tarun"]);
	await tend.climb();
	expect(requested(tend)).toEqual([{ kind: "reviewRequested", pr: 1, reviewers: ["tarun"] }]);
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["tarun"])).toEqual({ kind: "rule", logins: ["tarun"] });
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["REDDITARUN"])).toBeNull();
	await tend.reviewers.clear();
	expect(sourceNaming(tend.reviewers.sourcesOf(1), ["REDDITARUN"])).toBeNull();
});

test("each pass withdraws the station's open questions on the lead's board that no PR's ladder stands on, and never a reviewer question it keeps", async () => {
	const tend = await tendOf({ prs: [mine(1)] });
	stands.push(tend);
	const withdrawn: { ask: string; why: string }[] = [];
	const asker = {
		ask: async () => ({ id: "ask-reviewers" }),
		answerOf: () => null,
		isOpen: (id: string) => id === "ask-reviewers",
		withdraw: async (ask: string, why: string) => {
			withdrawn.push({ ask, why });
			return true;
		},
		raised: () => ["ask-reviewers", "ask-orphan"],
	};
	await tend.store().reviewers.asked().raise(asker, { repo: "acme/widgets", pr: 1, logins: ["alanpog"], requester: { sessionId: "s-1", callsign: "tawny-stork" } }, { tell: async () => {}, peopleOf: async () => [] });
	await tend.climb(asker);
	expect(withdrawn).toEqual([{ ask: "ask-orphan", why: "no longer needed" }]);
});
