import { afterEach, describe, expect, test } from "bun:test";

import { doesPass } from "../rules-engine/rules";
import { rulesHoldOf } from "./leases";
import { isNotHeldByRules } from "./rules";
import { NO_RULES, parseRule, withRules } from "../merge-rules";
import { withKept } from "./merge-rules";
import type { LeaseBook } from "../pr-leases";
import { tendOf, type Tend } from "./testing/tend";
import { UNSPLIT } from "./testing/side";
import { overviewOf } from "./lead";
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
const fedWhat = async (tend: Tend) => (await tend.leases.feed()).filter((entry) => entry.pr === 4101).map((entry) => entry.what);
const row = (tend: Tend, pr = 4101) => tend.seen().find((seen) => seen.number === pr)!;
const pageRow = (tend: Tend) => tend.store().rows().find((seen) => seen.number === 4101)!;
const mergeHold = async (tend: Tend, head = headOf(4101)) => rulesHoldOf(await tend.leases.book(), 4101, "merge", head);

describe("after: #4107 holds #4101 until #4107 merges", () => {
	test("merge and auto-merge are refused while #4107 is open; once it merges the rule shows met and merge goes through", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], { kind: "session", id: "sess-yak" });

		expect(await mergeHold(tend)).toBe("#4101 has unmet merge rules, so it does not merge and auto-merge stays off: merges after #4107. The Fixers page lists them; Fixers marks it ready once every rule holds.");
		await expect(tend.press.autoMerge(4101, true, { kind: "session", id: "sess-yak" })).rejects.toThrow("merges after #4107");
		await tend.tick();
		expect(pageRow(tend).mergeRules).toEqual([{ words: "Merges after #4107", rule: "merges after #4107", met: false, setBy: "a Tend session" }]);

		tend.github(4107, { isMerged: true });
		await tend.tick();
		expect(pageRow(tend).mergeRules).toEqual([{ words: "Merges after #4107", rule: "merges after #4107", met: true, setBy: "a Tend session" }]);
		expect(await mergeHold(tend)).toBeNull();
		await tend.press.autoMerge(4101, true);
		expect(writes(tend).at(-1)).toEqual({ kind: "autoMerge", pr: 4101, on: true, method: null });
	});

	test("Brian's own press is refused the same way, listing the rules", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107", "note: check SAML on staging"]);
		await expect(tend.press.autoMerge(4101, true)).rejects.toThrow("merges after #4107; Brian clears: check SAML on staging");
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
	});
});

describe("a new head unmeets the at-head rules", () => {
	test("it puts an approved PR back to draft, turns its auto-merge off, and the page and feed say so", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["preview"]);
		expect(writes(tend)).toEqual([{ kind: "autoMerge", pr: 4101, on: false, method: null }, { kind: "setDraft", pr: 4101, draft: true }]);
		await tend.press.ruleMet(4101, "preview", LINK, { kind: "session", id: "sess-yak" });
		expect(writes(tend).slice(2)).toEqual([{ kind: "setDraft", pr: 4101, draft: false }, { kind: "autoMerge", pr: 4101, on: true, method: null }]);

		tend.github(4101, { head: NEW_HEAD });
		await tend.tick();
		expect(writes(tend).slice(4)).toEqual([{ kind: "autoMerge", pr: 4101, on: false, method: null }, { kind: "setDraft", pr: 4101, draft: true }]);
		expect(pageRow(tend).mergeRules).toEqual([{ words: "A preview round passed at this head", rule: "a preview round passed at this head", met: false, setBy: "Brian" }]);
		expect(pageRow(tend).mergeRulesNotice).toBe("Auto-merge turned off at ccccccc: a preview round passed at this head is unmet.");
		expect((await fedWhat(tend)).slice(-2)).toEqual(["auto-merge off (merge rules unmet: a preview round passed at this head)", "draft (merge rules unmet: a preview round passed at this head)"]);
	});

	test("when every rule holds again the PR goes ready and is queued again", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["preview"]);
		await tend.tick();
		await tend.press.ruleMet(4101, "preview", LINK);
		await tend.tick();
		expect(writes(tend).slice(-2)).toEqual([{ kind: "setDraft", pr: 4101, draft: false }, { kind: "autoMerge", pr: 4101, on: true, method: null }]);
		expect(pageRow(tend).mergeRules).toEqual([{ words: "A preview round passed at this head", rule: "a preview round passed at this head", met: true, setBy: "Brian" }]);
		expect(pageRow(tend).mergeRulesNotice).toBeNull();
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

describe("the rules stay inside Tend", () => {
	test("passes over a held PR leave its description alone, and a note still refuses merge, auto-merge and the held draft's ready", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, recordedReviews: approvedAt(headOf(4101)) })] });
		const sets = tend.happened.filter((event) => event.kind === "bodySet").length;
		await tend.press.mergeRules(4101, ["note: check SAML on staging"]);
		await tend.tick();
		await tend.tick();
		expect(tend.body(4101)).toBe(BODY);
		expect(tend.happened.filter((event) => event.kind === "bodySet")).toHaveLength(sets);
		expect(await mergeHold(tend)).toContain("Brian clears: check SAML on staging");
		await expect(tend.press.autoMerge(4101, true)).rejects.toThrow("Brian clears: check SAML on staging");
		await expect(tend.press.setDraft(4101, false)).rejects.toThrow("Brian clears: check SAML on staging");
		await tend.press.mergeRules(4101, []);
		expect(tend.body(4101)).toBe(BODY);
		expect(await mergeHold(tend)).toBeNull();
	});

	test("an unapproved PR with an unmet rule goes to draft, its ready press is refused, and it goes ready once every rule holds", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"]);
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
		await expect(tend.press.setDraft(4101, false)).rejects.toThrow("merges after #4107");
		tend.github(4107, { isMerged: true });
		await tend.tick();
		expect(writes(tend).at(-1)).toEqual({ kind: "setDraft", pr: 4101, draft: false });
	});

	test("a PR that was already a draft stays one under an unmet rule and goes ready once every rule holds", async () => {
		const tend = await standing({ prs: [pr4101({ isDraft: true }), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"]);
		expect(writes(tend)).toEqual([]);
		await expect(tend.press.setDraft(4101, false)).rejects.toThrow("merges after #4107");
		tend.github(4107, { isMerged: true });
		await tend.tick();
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: false }]);
	});

	test("with no pending status to keep its CI from reading green, an unmet rule itself keeps self-review from starting, until the rules clear", async () => {
		const tend = await standing({ prs: [pr4101()] });
		const subject = () => tend.store().listed().find((each) => each.gh.number === 4101)!;
		expect(doesPass([isNotHeldByRules], subject(), ME)).toBe(true);
		await tend.press.mergeRules(4101, ["note: hold this"]);
		await tend.tick();
		expect(subject().gh.isCiGreen).toBe(true);
		expect(doesPass([isNotHeldByRules], subject(), ME)).toBe(false);
		expect(subject().gates.map((gate) => gate.name)).toEqual(["merge rules"]);
		await tend.press.mergeRules(4101, []);
		await tend.tick();
		expect(doesPass([isNotHeldByRules], subject(), ME)).toBe(true);
		expect(subject().gates).toEqual([]);
		expect(await mergeHold(tend)).toBeNull();
	});

	test("passes over a held PR make no GitHub write but the draft: no description, no comment", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107", "preview"]);
		const before = tend.happened.length;
		await tend.tick();
		await tend.tick();
		const after = tend.happened.slice(before).filter((event) => "pr" in event && event.pr === 4101);
		expect(after.filter((event) => event.kind === "bodySet" || event.kind === "setDraft" || event.kind === "autoMerge")).toEqual([]);
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
		expect(tend.body(4101)).toBe(BODY);
	});

	test("clearing the rules on a PR the station could not put to draft leaves no stuck rule and no merge refusal", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		tend.githubRefusesDraftOnce("GitHub is unavailable");
		await tend.press.mergeRules(4101, ["after: #4107"]);
		expect(writes(tend)).toEqual([]);
		expect(await mergeHold(tend)).toContain("merges after #4107");
		await tend.press.mergeRules(4101, []);
		expect(await mergeHold(tend)).toBeNull();
		await tend.press.autoMerge(4101, true);
		expect(writes(tend).at(-1)).toEqual({ kind: "autoMerge", pr: 4101, on: true, method: null });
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
	const lease = { pr: 4101, branch: "brian/guest-saml-2", project: "unfiled", holder: null, since: "2026-10-29T19:36:00.000Z", head: headOf(4101), headAt: "2026-10-29T19:36:00.000Z", delegated: [], gates: [], rules: current, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] };
	const book: LeaseBook = { version: 1, leases: [lease] };
	const written = withKept(book, 4101, judged, kept).leases[0]!.rules;
	expect(written.unmet).toContain("merges after #4107");
	expect(rulesHoldOf(withKept(book, 4101, judged, kept), 4101, "merge", headOf(4101))).toContain("merges after #4107");
});

describe("a chain of after: rules runs itself", () => {
	const landable = (number: number, branch: string, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", isDraft: false, branch, isApproved: true, recordedReviews: approvedAt(headOf(number)), remembered: { selfReviewedAtHead: true, landing: { by: "self-review", land: true, why: "clean" } }, ...over });
	const head = (over: Partial<WorldPull> = {}) => landable(4101, "brian/guest-saml-1", over);
	const next = (over: Partial<WorldPull> = {}) => landable(4102, "brian/guest-saml-2", over);
	const armed = (tend: Tend, pr: number) => tend.happened.filter((event) => event.kind === "autoMerge" && event.pr === pr && event.on).length;
	const chained = async (prs: WorldPull[]) => {
		const tend = await standing({ prs });
		await tend.press.mergeRules(4102, ["after: #4101"]);
		return tend;
	};
	const approvalsRead = async (tend: Tend, pr: number) => {
		await tend.reports.followups("sess-1", { pr, followups: [] });
		await tend.tick();
	};

	test("the head of a chain, once landable, is armed on the next pass, and the feed and its row say the chain rule armed it", async () => {
		const tend = await chained([head(), next()]);
		await tend.tick();
		expect(armed(tend, 4101)).toBe(1);
		expect((await fedWhat(tend)).at(-1)).toBe("auto-merge on, armed by Brian's chain rule");
		await approvalsRead(tend, 4101);
		expect(row(tend, 4101).headline).toBe("auto merge on · armed by the chain rule");
		await tend.tick();
		expect(armed(tend, 4101)).toBe(1);
	});

	test("a later PR stays unarmed while its after: PR is open, then arms once that PR merges and it is landable", async () => {
		const tend = await chained([head(), next()]);
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4102)).toBe(0);
		tend.github(4101, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4102)).toBe(1);
	});

	test("a chain PR whose CI is red, or that has no approval at its head, is not armed", async () => {
		const red = await chained([head({ ci: "failing" }), next()]);
		await red.tick();
		await red.tick();
		expect(armed(red, 4101)).toBe(0);
		const unapproved = await chained([head({ isApproved: false, recordedReviews: [] }), next()]);
		await unapproved.tick();
		await unapproved.tick();
		expect(armed(unapproved, 4101)).toBe(0);
	});

	test("after Brian turns auto-merge off, or presses Draft, the PR is not armed again until his Merge press", async () => {
		const tend = await chained([head(), next()]);
		await tend.tick();
		await tend.press.autoMerge(4101, false);
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4101)).toBe(1);
		await tend.press.autoMerge(4101, true);
		expect(armed(tend, 4101)).toBe(2);
		await tend.press.setDraft(4101, true);
		await tend.press.setDraft(4101, false);
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4101)).toBe(2);
	});

	test("an agent turning auto-merge off does not hold the chain", async () => {
		const tend = await chained([head(), next()]);
		await tend.tick();
		await tend.press.autoMerge(4101, false, { kind: "session", id: "sess-yak" });
		await tend.tick();
		expect(armed(tend, 4101)).toBe(2);
	});

	test("while the station's arm has not gone through, the Ready to merge row says the chain arms it instead of a press", async () => {
		const tend = await chained([head(), next()]);
		tend.githubRefusesAutoMergeOnce("GitHub is unavailable");
		await tend.tick();
		tend.githubRefusesAutoMergeOnce("GitHub is unavailable");
		await approvalsRead(tend, 4101);
		expect(armed(tend, 4101)).toBe(0);
		expect(row(tend, 4101)).toMatchObject({ plate: "ready", headline: "ready — the chain arms it", press: null });
	});

	test("an after: rule an agent set makes no chain: neither its PR nor the one it names is armed", async () => {
		const tend = await standing({ prs: [head(), next()] });
		await tend.press.mergeRules(4102, ["after: #4101"], { kind: "session", id: "sess-yak" });
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4101)).toBe(0);
	});

	test("Brian's hold outlasts the chain: auto-merge off before the chain exists, or rules removed and set again, it waits for his Merge press", async () => {
		const tend = await standing({ prs: [head({ isAutoMergeOn: true }), next()] });
		await tend.press.autoMerge(4101, false);
		await tend.press.mergeRules(4102, ["after: #4101"]);
		await tend.tick();
		await tend.press.mergeRules(4102, []);
		await tend.tick();
		await tend.press.mergeRules(4102, ["after: #4101"]);
		await tend.tick();
		await tend.tick();
		expect(armed(tend, 4101)).toBe(0);
	});

	test("a chain PR with an unmet rule goes to draft once, is not armed, and does not flap, approved or not", async () => {
		const unapproved = await chained([head(), next({ isApproved: false, recordedReviews: [] })]);
		const approved = await chained([head(), next()]);
		for (const tend of [unapproved, approved]) {
			await tend.tick();
			await tend.tick();
			await tend.tick();
			expect(armed(tend, 4102)).toBe(0);
			expect(tend.happened.filter((event) => event.kind === "setDraft" && event.pr === 4102)).toEqual([{ kind: "setDraft", pr: 4102, draft: true }]);
			await expect(tend.press.autoMerge(4102, true)).rejects.toThrow("merges after #4101");
			await expect(tend.press.setDraft(4102, false)).rejects.toThrow("merges after #4101");
		}
	});

	test("once its after: PR merges, a held chain PR goes ready and arms in the same pass", async () => {
		const tend = await chained([head(), next()]);
		tend.github(4101, { isMerged: true });
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft" && event.pr === 4102).map((event) => event.kind === "setDraft" && event.draft)).toEqual([true, false]);
		expect(armed(tend, 4102)).toBe(1);
	});

	test("Brian's Draft press on a PR under an unmet rule outlasts the rule: not marked ready, auto-merge not put back, until he says", async () => {
		const tend = await chained([head(), next({ isAutoMergeOn: true })]);
		await tend.press.setDraft(4102, true);
		tend.github(4101, { isMerged: true });
		await tend.tick();
		await tend.tick();
		const draftWrites = tend.happened.filter((event) => event.kind === "setDraft" && event.pr === 4102 && !event.draft);
		const onWrites = armed(tend, 4102);
		expect(draftWrites).toEqual([]);
		expect(onWrites).toBe(0);
		expect(await rulesHoldOf(await tend.leases.book(), 4102, "ready", headOf(4102))).toBeNull();
		await tend.press.setDraft(4102, false);
		await tend.press.autoMerge(4102, true);
		await tend.tick();
		expect(armed(tend, 4102)).toBe(1);
	});

	test("a PR with no rules and named by none is never armed", async () => {
		const tend = await standing({ prs: [head(), next()] });
		await tend.tick();
		await tend.tick();
		expect([armed(tend, 4101), armed(tend, 4102)]).toEqual([0, 0]);
		await approvalsRead(tend, 4101);
		expect(row(tend, 4101)).toMatchObject({ headline: "ready — turn auto merge on", press: "Merge" });
	});
});

describe("the lead reads each PR's merge rules on its overview and inspectPr rows", () => {
	const overviewRow = (tend: Tend, pr: number) => overviewOf(tend.store().rows().filter((seen) => seen.number === pr), () => undefined)[0]!;

	test("an unmet after: rule shows in the refusal's words, unmet, set by its session, holding draft; a met rule shows met", async () => {
		const tend = await tendOf({ prs: [pr4101(), pr4107] }, { workers: [{ sessionId: "sess-yak", slot: "sage-yak", branch: "brian/elsewhere", ahead: 1 }] });
		stands.push(tend);
		tend.writeBody(4101, BODY);
		await tend.tick();
		await tend.press.mergeRules(4101, ["after: #4107"], { kind: "session", id: "sess-yak" });
		await tend.tick();

		expect((await tend.leases.book()).leases.find((lease) => lease.pr === 4101)!.rules.drafted).toBe(true);
		expect(await mergeHold(tend)).toContain(": merges after #4107.");
		expect(overviewRow(tend, 4101).mergeRules).toEqual([{ rule: "merges after #4107", met: false, setBy: "sage-yak", holdsDraft: true }]);

		tend.github(4107, { isMerged: true });
		await tend.tick();
		expect(overviewRow(tend, 4101).mergeRules).toEqual([{ rule: "merges after #4107", met: true, setBy: "sage-yak", holdsDraft: false }]);
	});

	test("a PR with no rules shows none", async () => {
		const tend = await standing({ prs: [pr4101(), pr4107] });
		expect(overviewRow(tend, 4107).mergeRules).toEqual([]);
	});
});

describe("each merge-rule move leaves a note on the PR", () => {
	const YAK = { kind: "session", id: "sess-yak" } as const;
	const OTHER = { kind: "session", id: "sess-gone" } as const;
	const standingWithYak = async (world: World): Promise<Tend> => {
		const tend = await tendOf(world, { workers: [{ sessionId: "sess-yak", slot: "sage-yak", branch: "brian/elsewhere", ahead: 1 }] });
		stands.push(tend);
		tend.writeBody(4101, BODY);
		await tend.tick();
		return tend;
	};
	const notes = (tend: Tend) => tend.happened.flatMap((event) => (event.kind === "commented" && event.pr === 4101 ? [event.body] : []));
	const moves = (tend: Tend) => notes(tend).filter((body) => body.includes("moved this PR") || body.includes("back to ready"));

	test("drafting for an unmet after: rule posts one note naming the rule, the PR it waits on, who set it and what releases it", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], YAK);

		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
		expect(moves(tend)).toHaveLength(1);
		const [note] = moves(tend);
		expect(note).toStartWith("<!-- tend:merge-rules id=");
		expect(note).toContain("Tend's Fixers station moved this PR to draft");
		expect(note).toContain("merges after #4107 (#4107 is open)");
		expect(note).toMatch(/, set by sage-yak at 2026-09-11T\d\d:\d\d:\d\d\.\d{3}Z\n/);
		expect(note).toContain("It goes back to ready once #4107 merges.");
	});

	test("a setter Tend no longer knows is named as a Tend session", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], OTHER);
		expect(moves(tend)[0]).toMatch(/, set by a Tend session at 2026-09-11T\d\d:\d\d:\d\d\.\d{3}Z\n/);
	});

	test("later passes with the same unmet rules post nothing more, and once #4107 merges one back-to-ready note follows", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], YAK);
		const before = notes(tend).length;
		await tend.tick();
		await tend.tick();
		expect(notes(tend)).toHaveLength(before);

		tend.github(4107, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(writes(tend).at(-1)).toEqual({ kind: "setDraft", pr: 4101, draft: false });
		expect(moves(tend)).toHaveLength(2);
		expect(moves(tend)[1]).toContain("Every merge rule holds now, so Tend's Fixers station moved this PR back to ready.");
	});

	test("auto-merge off and on post no note of their own: only the draft and the ready do", async () => {
		const tend = await standing({ prs: [pr4101({ isApproved: true, isAutoMergeOn: true, recordedReviews: approvedAt(headOf(4101)) })] });
		await tend.press.mergeRules(4101, ["preview"]);
		await tend.press.ruleMet(4101, "preview", LINK);
		expect(writes(tend).map((write) => write.kind)).toEqual(["autoMerge", "setDraft", "setDraft", "autoMerge"]);
		expect(moves(tend)).toHaveLength(2);
		expect(moves(tend)[0]).toContain("a preview round passed at this head (none at");
		expect(moves(tend)[0]).toContain("set by Brian at");
		expect(moves(tend)[0]).toContain("It goes back to ready once a preview round passes at its head and is recorded.");
		expect(notes(tend).filter((body) => body.toLowerCase().includes("auto-merge"))).toEqual([]);
	});

	test("adding, replacing and clearing rules each post one note saying what changed, who changed it and what the PR now waits on", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], YAK);
		await tend.press.mergeRules(4101, ["preview"], YAK);
		await tend.press.mergeRules(4101, [], YAK);
		await tend.press.mergeRules(4101, [], YAK);

		const changed = notes(tend).filter((body) => body.includes("changed this PR's merge rules"));
		expect(changed).toHaveLength(3);
		expect(changed[0]).toContain("sage-yak changed this PR's merge rules: added merges after #4107.");
		expect(changed[0]).toContain("It now waits on: merges after #4107.");
		expect(changed[1]).toContain("sage-yak changed this PR's merge rules: replaced merges after #4107 with a preview round passed at this head.");
		expect(changed[1]).toContain("It now waits on: a preview round passed at this head.");
		expect(changed[2]).toContain("sage-yak changed this PR's merge rules: cleared a preview round passed at this head.");
		expect(changed[2]).toContain("It has no merge rules now.");
		for (const body of changed) expect(body).toStartWith("<!-- tend:merge-rules id=");
	});

	test("when the note cannot be posted the draft still stands and the failure is logged", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		tend.githubRefusesCommentsOn(4101, "GitHub is unavailable");
		await tend.press.mergeRules(4101, ["after: #4107"], YAK);

		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
		expect((await tend.leases.book()).leases.find((lease) => lease.pr === 4101)!.rules.drafted).toBe(true);
		expect(tend.warnings().filter((line) => line.startsWith("#4101's merge-rules note could not be posted"))).toHaveLength(2);
		await tend.tick();
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4101, draft: true }]);
	});

	test("the notes are plain comments: no status, no description banner", async () => {
		const tend = await standingWithYak({ prs: [pr4101(), pr4107] });
		await tend.press.mergeRules(4101, ["after: #4107"], YAK);
		tend.github(4107, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "bodySet")).toEqual([]);
		expect(tend.body(4101)).toBe(BODY);
		const ruleNotes = notes(tend).filter((body) => body.startsWith("<!-- tend:merge-rules "));
		expect(ruleNotes).toHaveLength(3);
		for (const body of ruleNotes) {
			expect(body).not.toMatch(/tend\/merge-rules|status check|banner/i);
			expect(body.match(/<!--[^]*?-->/g)).toHaveLength(1);
		}
	});
});

test("a rule the station sets is set by the side that runs it", async () => {
	const tend = await tendOf({ prs: [pr4101()] }, { side: { ...UNSPLIT, name: "reviewers" } });
	stands.push(tend);
	await tend.tick();
	await tend.press.mergeRules(4101, ["preview"], { kind: "station" });
	expect((await tend.store().mergeRules.read(4101)).rules).toEqual([{ rule: "a preview round passed at this head", setBy: "reviewers" }]);
});

describe("the Fixers lead clears a rule its own Worker set", () => {
	const PARROT = { kind: "session", id: "sess-parrot" } as const;
	const JACKAL = { kind: "session", id: "sess-jackal" } as const;
	const parrots = (setBy: string) => setBy === "sess-parrot";

	test("the lead removes the Worker's preview rule; the feed and PR note record it as for that Worker", async () => {
		const tend = await standing({ prs: [pr4101()] });
		await tend.press.mergeRules(4101, ["preview"], PARROT);
		await tend.press.mergeRules(4101, [], JACKAL, parrots);
		expect((await tend.leases.book()).leases.find((lease) => lease.pr === 4101)!.rules.rules).toEqual([]);
		expect((await fedWhat(tend)).filter((what) => what.startsWith("merge rules set")).at(-1)).toBe("merge rules set: none (removed 1 for a Tend session)");
		expect((await mergeHold(tend))).toBeNull();
	});

	test("the lead still cannot clear a note, nor a rule someone outside its Workers set; a Worker cannot clear another's rule", async () => {
		const tend = await standing({ prs: [pr4101()] });
		await tend.press.mergeRules(4101, ["preview", "note: check staging"], PARROT);
		await expect(tend.press.mergeRules(4101, ["preview"], JACKAL, parrots)).rejects.toThrow("Only Brian clears a note");
		await expect(tend.press.mergeRules(4101, ["note: check staging"], JACKAL, () => false)).rejects.toThrow("sess-parrot set it");
		await expect(tend.press.mergeRules(4101, ["note: check staging"], { kind: "session", id: "sess-yak" })).rejects.toThrow("sess-parrot set it");
	});
});
