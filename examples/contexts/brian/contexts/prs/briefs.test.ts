/**
 * What a fixer and a reviewer are told when they start: the PR and what is
 * wrong with it, the landing judgment and what landing and holding is for
 * their lane, the report as the completion boundary, and the person's own
 * words under their login. No brief names a person.
 */

import { describe, expect, test } from "bun:test";

import { fixBrief, reviewBrief, rereviewBrief } from "./lanes";
import { LANDING_JUDGMENT } from "./lib/landing-judgment";
import { EMPTY_MEMORY, type PullRequest, type Review } from "./memory";
import { factsOf } from "./testing/board";
import { DEV, ME, type Pull } from "./testing/world";

const pull = (given: Pull, instruction: string | null = null): PullRequest => ({ gh: factsOf(given, { prs: [given] }), memory: { ...EMPTY_MEMORY, instruction }, parent: null });

describe("the fix brief", () => {
	test("names the PR and what is wrong with it, then the judgment, then what landing and holding is for a fix: push, or commit and file ready until a person says Push it", () => {
		const brief = fixBrief(pull({ number: 3260, author: ME, ci: "failing", hasConflicts: true, baseHead: "a9177708e".padEnd(40, "0") }), DEV);
		expect(brief).toContain("Fix PR #3260 (brian/the-3260 → main)");
		expect(brief).toContain("GitHub reports CONFLICTING against main @ a917770: `git fetch origin main` and rebase onto FETCH_HEAD — this clone is --single-branch, so `origin/main` is not a real ref here; resolve conflicts.");
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("CONFLICTING");
		expect(brief).toContain("CI is failing; make it green.");
		expect(brief).toContain(LANDING_JUDGMENT);
		expect(brief.indexOf("CI is failing")).toBeLessThan(brief.indexOf(LANDING_JUDGMENT));
		expect(brief).toContain("Landing here is pushing: push the branch and file `pushed`.");
		expect(brief).toContain("Holding is committing without pushing: leave the commits on the branch, do not push, and file `ready`");
		expect(brief).toContain("tells you `Push it.`");
		expect(brief).toContain("- kind `pushed` with `head` (the full 40-hex SHA you pushed), `summary` and `why`;");
		expect(brief).toContain("- kind `ready` with `summary` and `why` when you held the fix — committed, not pushed;");
		expect(brief).toContain("- kind `question` with `question` when only a person can decide");
	});

	test("the person's words ride at the end under their login", () => {
		const brief = fixBrief(pull({ number: 3260, author: ME }, "keep the migration in one commit"), DEV);
		expect(brief.endsWith("\n@brian says: keep the migration in one commit")).toBe(true);
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("says:");
	});
});

describe("the review brief", () => {
	test("names the PR, the skill, then the judgment, then what landing and holding is for a review: posted as filed, or a draft for a person to post", () => {
		const brief = reviewBrief(pull({ number: 7, requestedReviewers: [ME] }), DEV);
		expect(brief).toContain("Review PR #7 (reviewer-alpha/the-7 → main)");
		expect(brief).toContain("Do not post to GitHub yourself; the PRs context posts.");
		expect(brief).toContain(LANDING_JUDGMENT);
		expect(brief).toContain("Landing here is the review being posted on GitHub as you filed it: file `reviewed` with `land: true`.");
		expect(brief).toContain("Holding is filing `reviewed` with `land: false`: the review waits as a draft for a person to read and post.");
		expect(brief).toContain("`findings` (one line each), `land` and `why`;");
		expect(brief).not.toContain("needsBrian");
	});

	test("the verdict is approve or request changes, never comment, and the person's words ride at the end under their login", () => {
		const brief = reviewBrief(pull({ number: 7, requestedReviewers: [ME], isAdr: true }, "the deadline field is the risky part"), DEV);
		expect(brief).toContain("`verdict` (APPROVE | REQUEST_CHANGES)");
		expect(brief).not.toContain("COMMENT");
		expect(brief.endsWith("\n@brian says: the deadline field is the risky part")).toBe(true);
	});

	test("a re-review after the head moved carries the judgment and the review's landing again, deciding afresh", () => {
		const draft: Review = { kind: "reviewed", head: "a".repeat(40), summary: "one finding", verdict: "REQUEST_CHANGES", findings: ["a finding"], land: false, why: "the first review on this repo" };
		const brief = rereviewBrief(pull({ number: 7, requestedReviewers: [ME], head: "b".repeat(40) }), draft);
		expect(brief).toContain("The head moved from aaaaaaa to bbbbbbb.");
		expect(brief).toContain("deciding afresh whether it lands or holds");
		expect(brief).toContain(LANDING_JUDGMENT);
		expect(brief).toContain("Landing here is the review being posted on GitHub");
	});
});

describe("no brief names a person", () => {
	test("a fixer and a reviewer read 'a person' or the settings' login, never a name written into the brief", () => {
		const pr = pull({ number: 7, requestedReviewers: [ME] }, "yes, on");
		for (const brief of [fixBrief(pr, DEV), reviewBrief(pr, DEV), rereviewBrief(pr, { kind: "reviewed", head: "a".repeat(40), summary: "", verdict: "REQUEST_CHANGES", findings: [], land: false, why: "why" })]) expect(brief).not.toMatch(/Brian/);
	});
});
