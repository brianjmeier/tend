import { afterEach, describe, expect, test } from "bun:test";

import { rulesHoldOf } from "./leases";
import { BANNER_END, BANNER_START, NO_RULES, parseRule, withRules } from "./lib/merge-rules";
import { withKept } from "./merge-rules";
import type { LeaseBook } from "./lib/pr-leases";
import { tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const NEW_HEAD = "c".repeat(40);
const LINK = "https://github.com/acme/repo/pull/4101#issuecomment-77";
const BODY = "## Why\n\nGuest SAML sign-in.\n";
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	tend.writeBody(4101, BODY);
	await tend.tick();
	return tend;
};
const approvedAt = (head: string) => [{ id: `approval-${head}`, head, by: "reviewer-alpha", state: "APPROVED" as const, body: "LGTM" }];
const pr4101 = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4101, author: ME, ci: "green", isDraft: false, branch: "brian/guest-saml-2", remembered: { selfReviewedAtHead: true }, ...over });
const pr4107: WorldPull = { number: 4107, author: ME, ci: "green", isDraft: false, branch: "brian/guest-saml-1", remembered: { selfReviewedAtHead: true } };
const writes = (tend: Tend) => tend.happened.filter((event) => (event.kind === "setDraft" || event.kind === "autoMerge") && event.pr === 4101);
const statuses = (tend: Tend) => tend.happened.flatMap((event) => (event.kind === "status" ? [[event.head.slice(0, 7), event.state]] : []));
const fedWhat = async (tend: Tend) => (await tend.leases.feed()).filter((entry) => entry.pr === 4101).map((entry) => entry.what);
const mergeHold = async (tend: Tend, head = headOf(4101)) => rulesHoldOf(await tend.leases.book(), 4101, "merge", head);

describe("after: #4107 holds #4101 until #4107 merges", () => {
	test("merge and auto-merge are refused while #4107 is open; once it merges the rule shows met and merge goes through", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], { kind: "session", id: "sess-yak" });

		expect(await mergeHold(tend)).toBe("#4101 has unmet merge rules, so it does not merge and auto-merge stays off: merges after #4107. They head its description; Pull Requests marks it ready once every rule holds.");
		await expect(tend.press.autoMerge(4101, true, { kind: "session", id: "sess-yak" })).rejects.toThrow("merges after #4107");
		expect(tend.body(4101)).toContain("- [ ] Merges after #4107: #4107 is open");

		tend.github(4107, { isMerged: true });
		await tend.tick();
		expect(tend.body(4101)).toContain(`- [x] Merges after #4107: #4107 merged at ${headOf(4107).slice(0, 7)}`);
		expect(await mergeHold(tend)).toBeNull();
		await tend.press.autoMerge(4101, true);
		expect(writes(tend).at(-1)).toEqual({ kind: "autoMerge", pr: 4101, on: true, method: null });
	});

	test("Brian's own press is refused the same way, listing the rules", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107", "note: check SAML on staging"]);
		await expect(tend.press.autoMerge(4101, true)).rejects.toThrow("merges after #4107; Brian clears: check SAML on staging");
		expect(writes(tend)).toEqual([]);
	});
});

describe("a new head unmeets the at-head rules", () => {
	test("it puts an approved PR back to draft, turns its auto-merge off, and the banner and feed say so", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["preview"]);
		expect(writes(tend)).toEqual([{ kind: "autoMerge", pr: 4101, on: false, method: null }, { kind: "setDraft", pr: 4101, draft: true }]);
		await tend.press.ruleMet(4101, "preview", LINK, { kind: "session", id: "sess-yak" });
		expect(writes(tend).slice(2)).toEqual([{ kind: "setDraft", pr: 4101, draft: false }, { kind: "autoMerge", pr: 4101, on: true, method: null }]);

		tend.github(4101, { head: NEW_HEAD });
		await tend.tick();
		expect(writes(tend).slice(4)).toEqual([{ kind: "autoMerge", pr: 4101, on: false, method: null }, { kind: "setDraft", pr: 4101, draft: true }]);
		expect(tend.body(4101)).toContain("- [ ] A preview round passed at this head: last passed at 4101dea; the head is ccccccc");
		expect(tend.body(4101)).toContain("> Auto-merge turned off at ccccccc: a preview round passed at this head is unmet.");
		expect((await fedWhat(tend)).slice(-2)).toEqual(["auto-merge off (merge rules unmet: a preview round passed at this head)", "draft (merge rules unmet: a preview round passed at this head)"]);
	});

	test("when every rule holds again the PR goes ready and is queued again", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["preview"]);
		await tend.tick();
		await tend.press.ruleMet(4101, "preview", LINK);
		await tend.tick();
		expect(writes(tend).slice(-2)).toEqual([{ kind: "setDraft", pr: 4101, draft: false }, { kind: "autoMerge", pr: 4101, on: true, method: null }]);
		expect(tend.body(4101)).toContain(`- [x] A preview round passed at this head: [${headOf(4101).slice(0, 7)}](${LINK})`);
		expect(tend.body(4101)).not.toContain("Auto-merge turned off");
	});

	test("while the rules hold it as a draft, Brian's ready press is refused and Pull Requests does not mark it ready", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["testRecord"]);
		await expect(tend.press.setDraft(4101, false)).rejects.toThrow("a test record posted at this head");
		await tend.tick();
		await tend.tick();
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
	});
});

test("an open gate keeps a PR whose rules all hold a draft with auto-merge off", async () => {
	const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
	await tend.press.mergeRules(4101, ["preview"]);
	await tend.press.setGate(4101, { kind: "brian" }, { name: "attack", check: "attack" });
	await tend.press.ruleMet(4101, "preview", LINK);
	await tend.tick();
	expect(writes(tend)).toEqual([{ kind: "autoMerge", pr: 4101, on: false, method: null }, { kind: "setDraft", pr: 4101, draft: true }]);
	await expect(tend.press.ruleMet(4101, "preview", `${LINK})\n- [x] forged`)).rejects.toThrow("The link must point into #4101");
});

test("a head no pass has judged yet still refuses auto-merge on its at-head rules", async () => {
	const tend = await standing({ prs: [pr4101()] });
	await tend.press.mergeRules(4101, ["preview"]);
	await tend.press.ruleMet(4101, "preview", LINK);
	tend.github(4101, { head: NEW_HEAD });
	await expect(tend.press.autoMerge(4101, true)).rejects.toThrow("a preview round passed at this head");
});

describe("the commit status and the banner", () => {
	test("tend/merge-rules is pending while a rule is unmet and success when none is", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		expect(statuses(tend)).toEqual([]);
		await tend.press.mergeRules(4101, ["after: #4107"]);
		await tend.tick();
		expect(statuses(tend)).toEqual([["4101dea", "pending"]]);
		tend.github(4107, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(statuses(tend)).toEqual([["4101dea", "pending"], ["4101dea", "success"]]);
	});

	test("the banner is one block at the top, rewritten in place, and clearing the rules leaves the body as it was", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"]);
		await tend.tick();
		const body = tend.body(4101);
		expect(body.startsWith(BANNER_START)).toBe(true);
		expect(body.endsWith(`${BANNER_END}\n\n${BODY}`)).toBe(true);
		expect(body.split(BANNER_START)).toHaveLength(2);
		const sets = tend.happened.filter((event) => event.kind === "bodySet").length;
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "bodySet")).toHaveLength(sets);
		await tend.press.mergeRules(4101, []);
		expect(tend.body(4101)).toBe(BODY);
		expect(statuses(tend).at(-1)).toEqual(["4101dea", "success"]);
	});

	test("an agent cannot drop a rule Brian set", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"]);
		await expect(tend.press.mergeRules(4101, [], { kind: "session", id: "sess-yak" })).rejects.toThrow("Only Brian or whoever set it removes merges after #4107");
	});
});

test("rules set while a pass judged the old ones stay unmet once the pass writes back", () => {
	const judged = withRules(NO_RULES, [parseRule("preview", "brian")], "brian").book;
	const kept = { ...judged, unmet: [], judgedAt: headOf(4101) };
	const current = withRules(judged, [parseRule("preview", "brian"), parseRule("after: #4107", "brian")], "brian").book;
	const lease = { pr: 4101, branch: "brian/guest-saml-2", project: "unfiled", holder: null, since: "2026-10-29T19:36:00.000Z", head: headOf(4101), headAt: "2026-10-29T19:36:00.000Z", delegated: [], gates: [], rules: current, pending: null, released: [], woke: null, kept: null, hold: null };
	const book: LeaseBook = { version: 1, leases: [lease] };
	const written = withKept(book, 4101, judged, kept).leases[0]!.rules;
	expect(written.unmet).toContain("merges after #4107");
	expect(rulesHoldOf(withKept(book, 4101, judged, kept), 4101, "merge", headOf(4101))).toContain("merges after #4107");
});
