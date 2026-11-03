import { expect, test } from "bun:test";

import { headsAtArming, prMatches, type PrHead } from "./monitor-kinds";
import type { PrMonitor, PrRequirement } from "./worker-monitors";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

const green = (number: number, head: string): PrHead => ({ number, head, isCiGreen: true, ciGap: "none", reviewBotVerdictAtHead: "APPROVED" });

const watch = (prs: number[] | "open", require: PrRequirement[], arming: ReturnType<typeof headsAtArming>): PrMonitor => ({
	id: "monitor-1",
	sessionId: "sess-lead",
	name: "ready",
	createdAt: "2026-10-30T11:49:27.000Z",
	updatedAt: "2026-10-30T11:49:27.000Z",
	kind: "pr",
	pr: { prs, require, firedHeads: {}, ...arming },
	then: { kind: "mail" },
});

test("a watch armed while the station still reads head A and GitHub's head is B never fires for A, and fires for B once it is read green", () => {
	const arming = headsAtArming([3997], [{ number: 3997, head: A }], new Map([[3997, B]]));
	expect(arming).toEqual({ armedHeads: { "3997": B }, staleHeads: { "3997": A } });
	const record = watch([3997], ["ci-green-at-head", "bot-approved-at-head"], arming);
	expect(prMatches([green(3997, A)], record)).toEqual([]);
	expect(prMatches([green(3997, B)], record)).toEqual([{ pr: 3997, head: B }]);
});

test("new-head armed at B holds only for a head other than B", () => {
	const record = watch([12], ["new-head"], headsAtArming([12], [{ number: 12, head: B }], new Map([[12, B]])));
	expect(prMatches([green(12, B)], record)).toEqual([]);
	expect(prMatches([green(12, C)], record)).toEqual([{ pr: 12, head: C }]);
});

test("when GitHub's live heads cannot be read, the last-read head counts as seen and nothing fires until the head changes", () => {
	const arming = headsAtArming([12], [{ number: 12, head: A }], null);
	expect(arming).toEqual({ armedHeads: {}, staleHeads: { "12": A } });
	const record = watch([12], ["ci-green-at-head"], arming);
	expect(prMatches([green(12, A)], record)).toEqual([]);
	expect(prMatches([green(12, C)], record)).toEqual([{ pr: 12, head: C }]);
});

test("a watch on every open PR counts each head last read as seen, and fires for a PR opened later", () => {
	const record = watch("open", ["ci-green-at-head"], headsAtArming("open", [{ number: 12, head: A }], null));
	expect(prMatches([green(12, A), green(13, B)], record)).toEqual([{ pr: 13, head: B }]);
	expect(prMatches([green(12, C)], record)).toEqual([{ pr: 12, head: C }]);
});
