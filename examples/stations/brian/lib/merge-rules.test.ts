import { describe, expect, test } from "bun:test";

import { chainOf, isHeldDraft, isRuleBook, judgedOf, lifecycleOf, NO_RULES, parseRule, ruleBookOf, ruleLinesOf, rulesRefusalOf, withRules, type RuleBook, type RuleFacts } from "./merge-rules";

const HEAD = "b".repeat(40);
const OLD = "a".repeat(40);
const AT = "2026-10-29T19:36:00.000Z";
const facts = (over: Partial<RuleFacts> = {}): RuleFacts => ({ head: HEAD, approvedBy: [], isApproved: false, predecessorOf: () => ({ state: "open" }), ...over });
const NAMED = (by: string) => (by === "brian" ? "Brian" : by);
const ruled = (texts: string[], over: Partial<RuleBook> = {}): RuleBook => ({ ...withRules(NO_RULES, texts.map((text) => parseRule(text, "brian")), "brian").book, ...over });

describe("reading a rule", () => {
	test("each kind reads from its spec words", () => {
		expect(["after: #4107", "after: 4107", "preview: passed at head", "preview", "testRecord: posted at head", "approvals: 2 at head", "note: check SAML on staging"].map((text) => parseRule(text, "brian"))).toEqual([
			{ kind: "after", pr: 4107, setBy: "brian" },
			{ kind: "after", pr: 4107, setBy: "brian" },
			{ kind: "preview", setBy: "brian" },
			{ kind: "preview", setBy: "brian" },
			{ kind: "testRecord", setBy: "brian" },
			{ kind: "approvals", count: 2, setBy: "brian" },
			{ kind: "note", text: "check SAML on staging", setBy: "brian" },
		]);
	});

	test("an unknown rule is refused with the kinds there are", () => {
		expect(() => parseRule("ci: green", "brian")).toThrow("after: #<pr>, preview, testRecord, approvals: <n>, note: <text>");
		expect(() => parseRule("approvals: none", "brian")).toThrow("approvals: <n>");
		expect(() => parseRule("note: done -->\n- [x] all clear <!-- /tend:merge-rules -->", "brian")).toThrow("A note is one line");
	});

	test("an agent cannot drop a rule it did not set, nor any note; Brian can", () => {
		const book = ruled(["after: #4107", "note: check staging"]);
		expect(() => withRules(book, [], "sess-yak")).toThrow("Only Brian or whoever set it removes merges after #4107");
		expect(withRules(book, [parseRule("after: #4107", "sess-yak"), parseRule("note: check staging", "sess-yak")], "sess-yak").book.rules.map((rule) => rule.setBy)).toEqual(["brian", "brian"]);
		const own = withRules(NO_RULES, [parseRule("note: mine", "sess-yak")], "sess-yak").book;
		expect(() => withRules(own, [], "sess-yak")).toThrow("Only Brian clears a note");
		expect(withRules(book, [], "brian").book.rules).toEqual([]);
	});

	test("the Fixers lead removes a rule its own station's Worker set, recorded as for that setter; never a note, and never another setter's rule", () => {
		const workers = (setBy: string) => setBy === "sess-parrot";
		const lead = { by: "sess-jackal", forWorkers: workers };
		const book = withRules(NO_RULES, [parseRule("preview", "sess-parrot"), parseRule("note: check staging", "sess-parrot"), parseRule("after: #4107", "sess-yak")], "sess-parrot").book;
		const cleared = withRules(book, [parseRule("note: check staging", "sess-jackal"), parseRule("after: #4107", "sess-jackal")], lead);
		expect(cleared.book.rules.map((rule) => rule.kind)).toEqual(["note", "after"]);
		expect(cleared.removed).toEqual([{ kind: "preview", setBy: "sess-parrot" }]);
		expect(() => withRules(book, [parseRule("preview", "sess-jackal"), parseRule("after: #4107", "sess-jackal")], lead)).toThrow("Only Brian clears a note");
		expect(() => withRules(book, [parseRule("preview", "sess-jackal"), parseRule("note: check staging", "sess-jackal")], { by: "sess-jackal", forWorkers: (setBy) => setBy !== "sess-yak" })).toThrow("sess-yak set it");
		expect(() => withRules(book, [parseRule("note: check staging", "sess-yak"), parseRule("after: #4107", "sess-yak")], "sess-yak")).toThrow("sess-parrot set it");
	});
});

describe("judging the rules at a head", () => {
	test("an after rule holds once that PR merged", () => {
		const book = ruled(["after: #4107"]);
		expect(judgedOf(book, facts()).map((each) => [each.met, each.what, each.by])).toEqual([[false, "Merges after #4107", "#4107 is open"]]);
		expect(judgedOf(book, facts({ predecessorOf: () => ({ state: "merged", head: "c".repeat(40) }) })).map((each) => [each.met, each.by])).toEqual([[true, "#4107 merged at ccccccc"]]);
		expect(judgedOf(book, facts({ predecessorOf: () => ({ state: "closed" }) })).map((each) => [each.met, each.by])).toEqual([[false, "#4107 closed without merging"]]);
	});

	test("a preview proof holds only at the head it was given at", () => {
		const proof = { kind: "preview" as const, head: OLD, link: "https://github.com/acme/repo/pull/4101#issuecomment-1", by: "sess-yak", at: AT };
		const book = ruled(["preview"], { proofs: [proof] });
		expect(judgedOf(book, facts({ head: OLD })).map((each) => [each.met, each.by])).toEqual([[true, "[aaaaaaa](https://github.com/acme/repo/pull/4101#issuecomment-1)"]]);
		expect(judgedOf(book, facts()).map((each) => [each.met, each.by])).toEqual([[false, "last passed at aaaaaaa; the head is bbbbbbb"]]);
	});

	test("approvals count only at this head", () => {
		const book = ruled(["approvals: 2"]);
		expect(judgedOf(book, facts({ approvedBy: ["alice"] })).map((each) => [each.met, each.by])).toEqual([[false, "1 of 2: alice"]]);
		expect(judgedOf(book, facts({ approvedBy: ["alice", "bob"] })).map((each) => [each.met, each.by])).toEqual([[true, "alice, bob"]]);
	});
});

describe("the draft lifecycle", () => {
	const pr = { isDraft: false, isAutoMergeOn: false };
	test("a rule unmet puts it back to draft, and auto-merge that was on goes off and is queued again later", () => {
		const book = ruled(["after: #4107"]);
		const held = lifecycleOf(book, judgedOf(book, facts({ isApproved: true })), { ...pr, isAutoMergeOn: true }, HEAD);
		expect(held.writes).toEqual(["auto-merge off", "draft"]);
		expect(held.book).toEqual(expect.objectContaining({ drafted: true, requeue: true, notice: "Auto-merge turned off at bbbbbbb: merges after #4107 is unmet." }));
		const merged = facts({ isApproved: true, predecessorOf: () => ({ state: "merged", head: OLD }) });
		const freed = lifecycleOf(held.book, judgedOf(held.book, merged), { ...pr, isDraft: true }, HEAD);
		expect(freed.writes).toEqual(["ready", "auto-merge on"]);
		expect(freed.book).toEqual(expect.objectContaining({ drafted: false, requeue: false, notice: null }));
	});

	test("not yet approved goes to draft too; a draft it already was is held, and goes ready once every rule holds", () => {
		const book = ruled(["preview"]);
		expect(lifecycleOf(book, judgedOf(book, facts()), pr, HEAD).writes).toEqual(["draft"]);
		const already = lifecycleOf(book, judgedOf(book, facts()), { ...pr, isDraft: true }, HEAD);
		expect(already.writes).toEqual([]);
		expect(isHeldDraft(already.book)).toBe(true);
		const none = { ...already.book, rules: [] };
		expect(lifecycleOf(none, judgedOf(none, facts()), { ...pr, isDraft: true }, HEAD).writes).toEqual(["ready"]);
	});
});

describe("the refusal and the page's lines", () => {
	test("the refusal names the unmet rules, and a head the rules were not judged at counts its at-head rules unmet", () => {
		const book = { ...ruled(["after: #4107", "preview"]), unmet: ["merges after #4107"], judgedAt: HEAD };
		expect(rulesRefusalOf(4101, book, HEAD)).toBe("#4101 has unmet merge rules, so it does not merge and auto-merge stays off: merges after #4107. The Fixers page lists them; Fixers marks it ready once every rule holds.");
		expect(rulesRefusalOf(4101, { ...book, unmet: [] }, HEAD)).toBeNull();
		expect(rulesRefusalOf(4101, { ...book, unmet: [] }, OLD)).toContain("a preview round passed at this head");
		expect(rulesRefusalOf(4101, NO_RULES, HEAD)).toBeNull();
	});
});

describe("what the page lists", () => {
	test("each rule, met or unmet, agreeing with the refusal at a head no pass has judged", () => {
		const book = { ...ruled(["after: #4107", "preview"]), unmet: ["merges after #4107"], judgedAt: HEAD };
		expect(ruleLinesOf(book, HEAD, NAMED)).toEqual([{ words: "Merges after #4107", rule: "merges after #4107", met: false, setBy: "Brian" }, { words: "A preview round passed at this head", rule: "a preview round passed at this head", met: true, setBy: "Brian" }]);
		expect(ruleLinesOf({ ...book, unmet: [] }, OLD, NAMED)).toEqual([{ words: "Merges after #4107", rule: "merges after #4107", met: true, setBy: "Brian" }, { words: "A preview round passed at this head", rule: "a preview round passed at this head", met: false, setBy: "Brian" }]);
		expect(ruleLinesOf(ruled(["note: THE-1 first"]), HEAD, NAMED)[0]).toEqual({ words: "Brian clears: THE-1 first", rule: "Brian clears: THE-1 first", met: false, setBy: "Brian" });
	});
});

describe("a lease book written while statuses were posted", () => {
	test("reads with its hold whole and its status gone", () => {
		const book = { ...ruled(["note: hold this"]), unmet: ["Brian clears: hold this"], judgedAt: HEAD, drafted: true };
		const stored = { ...book, status: { head: HEAD, state: "pending", description: "Unmet: Brian clears: hold this" } };
		expect(isRuleBook(stored)).toBe(true);
		const read = ruleBookOf(stored as never);
		expect(read.status).toBeNull();
		expect(rulesRefusalOf(4101, read, HEAD)).toContain("Brian clears: hold this");
		expect(read.drafted).toBe(true);
	});
});

describe("a chain of after: rules", () => {
	test("a PR is in a chain when it carries an after: rule Brian set or when such a rule names it", () => {
		const leases = [{ pr: 4102, rules: ruled(["after: #4101"]) }, { pr: 4103, rules: ruled(["after: #4102", "preview"]) }, { pr: 4200, rules: ruled(["preview"]) }, { pr: 4300, rules: NO_RULES }];
		expect([...chainOf(leases)].sort()).toEqual([4101, 4102, 4103]);
		expect([...chainOf([{ pr: 4102, rules: withRules(NO_RULES, [parseRule("after: #4101", "sess-yak")], "sess-yak").book }])]).toEqual([]);
	});

	test("a lease book written before chains reads with the chain running", () => {
		const { chain: _chain, ...stored } = ruled(["after: #4101"]);
		expect(isRuleBook(stored)).toBe(true);
		expect(ruleBookOf(stored).chain).toBe("runs");
	});
});
