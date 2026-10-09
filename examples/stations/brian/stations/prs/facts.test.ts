import { expect, test } from "bun:test";

import { fixBrief } from "./briefs";
import { factsOf, PULLS_QUERY } from "./facts";
import { EMPTY_MEMORY } from "./memory";
import { FLAKY_TICKETS, nodeOf } from "./testing/tend";

test("an incomplete label page cannot make an ADR eligible for an ordinary auto-push", () => {
	const world = { prs: [{ number: 1 }] };
	const now = Date.parse("2026-09-25T12:00:00Z");
	const node = nodeOf(world.prs[0]!, world, now, now - 60 * 60_000);
	const labels = { nodes: Array.from({ length: 20 }, (_, index) => ({ name: `other-${index}` })), pageInfo: { hasNextPage: true } };
	const facts = factsOf({ ...node, labels }, { me: "brian", reviewBot: "bot", now: Date.parse("2026-09-25T12:00:00Z") });
	expect(facts.isAdr).toBe(true);
	expect(fixBrief({ gh: facts, memory: EMPTY_MEMORY, parent: null }, "brian", FLAKY_TICKETS)).toContain("commit locally, do not push or undraft");
	expect(PULLS_QUERY).toContain("labels(first: 20) { pageInfo { hasNextPage }");
});
