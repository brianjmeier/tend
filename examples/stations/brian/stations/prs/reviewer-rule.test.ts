import { afterEach, expect, test } from "bun:test";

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
